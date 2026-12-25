/**
 * NEXCHAT Experience Studio:
 * - 15 Bespoke Chat List Templates (Pic 1/2 Refs, 5 Studio, 4 Apple Liquid Glass, 4 Samsung One UI)
 * - 20 Frosted Glassmorphism Chat List Themes & Picture/Profile Backdrop
 * - 10 Light + 10 Dark App Themes
 * - Zero-Lazy Instant Local DataURL Pre-Decode Cache
 * - 120Hz Swiping, Scroll Elasticity, & Typing Keystroke FX across Direct & Group Chats
 */

import { isLowEndMode, rafThrottle } from './low-end-perf.js';

function ensureChatListTemplatesStylesheet() {
  if (typeof document === 'undefined' || !document.head) return;
  try {
    if (document.documentElement?.dataset?.nexChatlistTemplatesLoaded === '1') return;
    if (document.querySelector('link[href*="chat-list-templates.css"]')) {
      if (document.documentElement) document.documentElement.dataset.nexChatlistTemplatesLoaded = '1';
      return;
    }
    const link = document.createElement('link');
    link.id = 'nexChatListTemplatesStylesheet';
    link.rel = 'stylesheet';
    link.href = 'css/chat-list-templates.css?v=1.0';
    document.head.appendChild(link);
    if (document.documentElement) document.documentElement.dataset.nexChatlistTemplatesLoaded = '1';
  } catch (_) {}
}

export const CHAT_LIST_TEMPLATES = [
  // 2 Reference Presets
  {
    id: 'glass-studio',
    name: 'Glass Cards',
    label: 'Glass Cards',
    group: 'reference',
    groupLabel: 'Reference Presets',
    tag: 'Pic 1 Ref',
    usesGlassBackdrop: true,
    icon: 'fa-solid fa-layer-group',
    accentPreview: 'linear-gradient(135deg, #10b981 0%, #38bdf8 100%)',
    description: 'Floating frosted glassmorphism cards over backdrop with glowing emerald active state'
  },
  {
    id: 'classic',
    name: 'Classic Flat',
    label: 'Classic Flat',
    group: 'reference',
    groupLabel: 'Reference Presets',
    tag: 'Pic 2 Ref',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-list',
    accentPreview: 'linear-gradient(135deg, #111b21 0%, #00c896 100%)',
    description: 'Full-width borderless list rows, neon-ring avatars & crisp 1px hairline dividers'
  },
  // 5 Brand-New NEXCHAT Studio Templates
  {
    id: 'swift-compact',
    name: 'Swift Compact',
    label: 'Swift Compact',
    group: 'studio',
    groupLabel: 'NEXCHAT Studio',
    tag: 'Fast Scan',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-bolt',
    accentPreview: 'linear-gradient(135deg, #0ea5e9 0%, #10b981 100%)',
    description: 'Tight 54–60px rows, 38px squircles, tabular timestamps & 3px left unread rail'
  },
  {
    id: 'aurora-bento',
    name: 'Aurora Bento',
    label: 'Aurora Bento',
    group: 'studio',
    groupLabel: 'NEXCHAT Studio',
    tag: 'Editorial',
    usesGlassBackdrop: true,
    icon: 'fa-solid fa-wand-magic-sparkles',
    accentPreview: 'linear-gradient(135deg, #6366f1 0%, #10b981 100%)',
    description: '20px dual-surface gradient bento cards, 52px rounded portraits & floating capsule'
  },
  {
    id: 'terminal-grid',
    name: 'Terminal Grid',
    label: 'Terminal Grid',
    group: 'studio',
    groupLabel: 'NEXCHAT Studio',
    tag: 'Power User',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-terminal',
    accentPreview: 'linear-gradient(135deg, #0f172a 0%, #22d3ee 100%)',
    description: 'Architectural 1px bordered 8px cells, 42px beveled avatars & [3] monospace badge'
  },
  {
    id: 'minimal-air',
    name: 'Air Minimal',
    label: 'Air Minimal',
    group: 'studio',
    groupLabel: 'NEXCHAT Studio',
    tag: 'Calm UI',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-feather',
    accentPreview: 'linear-gradient(135deg, #cbd5e1 0%, #475569 100%)',
    description: 'Zero-clutter whitespace, 50px circular portraits, inset hairline & soft dot badge'
  },
  {
    id: 'neon-dock',
    name: 'Neon Dock',
    label: 'Neon Dock',
    group: 'studio',
    groupLabel: 'NEXCHAT Studio',
    tag: 'Split Dock',
    usesGlassBackdrop: true,
    icon: 'fa-solid fa-sliders',
    accentPreview: 'linear-gradient(135deg, #00ff88 0%, #8b5cf6 100%)',
    description: '14px asymmetric card, 4px gradient unread bar, 46px halo squircle & split meta'
  },
  // 4 Apple Liquid Glass Templates
  {
    id: 'apple-liquid-refraction',
    name: 'iOS 26 Liquid',
    label: 'iOS 26 Liquid',
    group: 'apple',
    groupLabel: 'Apple Liquid Glass',
    tag: 'iOS 26',
    usesGlassBackdrop: true,
    icon: 'fa-solid fa-droplet',
    accentPreview: 'linear-gradient(135deg, #60a5fa 0%, #e0f2fe 100%)',
    description: 'Translucent iOS 26 specular refraction glass pill cards with crisp specular rims'
  },
  {
    id: 'apple-spatial-vision',
    name: 'visionOS Spatial',
    label: 'visionOS Spatial',
    group: 'apple',
    groupLabel: 'Apple Liquid Glass',
    tag: 'visionOS',
    usesGlassBackdrop: true,
    icon: 'fa-solid fa-cube',
    accentPreview: 'linear-gradient(135deg, #334155 0%, #94a3b8 100%)',
    description: '24px visionOS floating depth slabs with glass-ring circular avatars'
  },
  {
    id: 'apple-ios-inset',
    name: 'iOS Grouped',
    label: 'iOS Grouped',
    group: 'apple',
    groupLabel: 'Apple Liquid Glass',
    tag: 'Grouped',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-bars-staggered',
    accentPreview: 'linear-gradient(135deg, #2563eb 0%, #60a5fa 100%)',
    description: 'Grouped iOS inset list stack with crisp inset hairlines & clean circular avatars'
  },
  {
    id: 'apple-dynamic-dock',
    name: 'Dynamic Island',
    label: 'Dynamic Island',
    group: 'apple',
    groupLabel: 'Apple Liquid Glass',
    tag: 'Capsule',
    usesGlassBackdrop: true,
    icon: 'fa-solid fa-capsules',
    accentPreview: 'linear-gradient(135deg, #09090b 0%, #38bdf8 100%)',
    description: '26px pill-shaped Dynamic Island glass chrome with nested circular avatars'
  },
  // 4 Samsung Galaxy / One UI Templates
  {
    id: 'samsung-oneui-curves',
    name: 'One UI Curves',
    label: 'One UI Curves',
    group: 'samsung',
    groupLabel: 'Samsung One UI / Galaxy',
    tag: 'One UI',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-shapes',
    accentPreview: 'linear-gradient(135deg, #1d4ed8 0%, #10b981 100%)',
    description: 'One UI 26px continuous curved cards with generous spacing & 48px squircle avatars'
  },
  {
    id: 'samsung-galaxy-ultra',
    name: 'Galaxy Ultra',
    label: 'Galaxy Ultra',
    group: 'samsung',
    groupLabel: 'Samsung One UI / Galaxy',
    tag: 'Titanium',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-shield-halved',
    accentPreview: 'linear-gradient(135deg, #475569 0%, #f59e0b 100%)',
    description: 'Matte titanium cards with sharp 3px edge strip & bold geometric sender weight'
  },
  {
    id: 'samsung-fold-split',
    name: 'Galaxy Z Fold',
    label: 'Galaxy Z Fold',
    group: 'samsung',
    groupLabel: 'Samsung One UI / Galaxy',
    tag: 'Z Fold',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-table-columns',
    accentPreview: 'linear-gradient(135deg, #0f172a 0%, #3b82f6 100%)',
    description: 'Balanced split-column cards isolating timestamp & unread badge in a right rail'
  },
  {
    id: 'samsung-knox-minimal',
    name: 'Knox Minimal',
    label: 'Knox Minimal',
    group: 'samsung',
    groupLabel: 'Samsung One UI / Galaxy',
    tag: 'Knox',
    usesGlassBackdrop: false,
    icon: 'fa-solid fa-lock',
    accentPreview: 'linear-gradient(135deg, #1e293b 0%, #2dd4bf 100%)',
    description: 'High-legibility recessed hairline graphite/ceramic cards with crisp ring avatars'
  }
];

export const NEW_CHAT_LIST_TEMPLATES = CHAT_LIST_TEMPLATES.filter((t) => t.group === 'studio');
export const APPLE_CHAT_LIST_TEMPLATES = CHAT_LIST_TEMPLATES.filter((t) => t.group === 'apple');
export const SAMSUNG_CHAT_LIST_TEMPLATES = CHAT_LIST_TEMPLATES.filter((t) => t.group === 'samsung');

const CHAT_LIST_TEMPLATE_GROUPS = [
  { id: 'reference', label: 'Reference Presets', shortLabel: 'Ref' },
  { id: 'studio', label: 'NEXCHAT Studio', shortLabel: 'Studio' },
  { id: 'apple', label: 'Apple Liquid Glass', shortLabel: 'Apple' },
  { id: 'samsung', label: 'Samsung One UI / Galaxy', shortLabel: 'Samsung' }
];

const CHATLIST_GLASS_THEMES = [
  { id: 'none', label: 'Default Clean List', swatch: 'linear-gradient(135deg, #111b21, #202c33)', glass: false },
  { id: 'telegram-glass', label: 'Telegram Frosted Glass', swatch: 'linear-gradient(135deg, rgba(0,168,132,0.62), rgba(5,150,105,0.82))', glass: true },
  { id: 'liquid-crystal', label: 'Liquid Crystal', swatch: 'linear-gradient(135deg, rgba(16,185,129,0.58), rgba(6,182,212,0.78))', glass: true },
  { id: 'midnight-obsidian', label: 'Midnight Obsidian Glass', swatch: 'linear-gradient(135deg, rgba(30,41,59,0.78), rgba(15,23,42,0.92))', glass: true },
  { id: 'glass-frost', label: 'Pure Glass Frost', swatch: 'linear-gradient(135deg, rgba(148,163,184,0.48), rgba(226,232,240,0.34))', glass: true },
  { id: 'crimson-velvet-glass', label: 'Crimson Velvet Glass', swatch: 'linear-gradient(135deg, rgba(225,29,72,0.62), rgba(159,18,57,0.8))', glass: true },
  { id: 'arctic-ice-glass', label: 'Arctic Ice Glass', swatch: 'linear-gradient(135deg, rgba(56,189,248,0.55), rgba(14,116,144,0.75))', glass: true },
  { id: 'cyber-violet-glass', label: 'Cyber Violet Glass', swatch: 'linear-gradient(135deg, rgba(139,92,246,0.62), rgba(109,40,217,0.8))', glass: true },
  { id: 'solar-amber-glass', label: 'Solar Amber Glass', swatch: 'linear-gradient(135deg, rgba(245,158,11,0.58), rgba(180,83,9,0.78))', glass: true },
  { id: 'rose-quartz-glass', label: 'Rose Quartz Glass', swatch: 'linear-gradient(135deg, rgba(244,114,182,0.55), rgba(190,24,93,0.72))', glass: true },
  { id: 'neon-cyan-glass', label: 'Neon Cyan Glass', swatch: 'linear-gradient(135deg, rgba(34,211,238,0.58), rgba(8,145,178,0.78))', glass: true },
  { id: 'emerald-matrix-glass', label: 'Emerald Matrix Glass', swatch: 'linear-gradient(135deg, rgba(16,185,129,0.62), rgba(4,120,87,0.82))', glass: true },
  { id: 'graphite-smoke-glass', label: 'Graphite Smoke Glass', swatch: 'linear-gradient(135deg, rgba(71,85,105,0.65), rgba(30,41,59,0.85))', glass: true },
  { id: 'cobalt-deep-glass', label: 'Cobalt Deep Glass', swatch: 'linear-gradient(135deg, rgba(37,99,235,0.62), rgba(30,64,175,0.82))', glass: true },
  { id: 'royal-amethyst-glass', label: 'Royal Amethyst Glass', swatch: 'linear-gradient(135deg, rgba(168,85,247,0.58), rgba(126,34,206,0.8))', glass: true },
  { id: 'sunset-coral-glass', label: 'Sunset Coral Glass', swatch: 'linear-gradient(135deg, rgba(251,113,133,0.58), rgba(249,115,22,0.72))', glass: true },
  { id: 'mint-breeze-glass', label: 'Mint Breeze Glass', swatch: 'linear-gradient(135deg, rgba(52,211,153,0.55), rgba(13,148,136,0.75))', glass: true },
  { id: 'champagne-gold-glass', label: 'Champagne Gold Glass', swatch: 'linear-gradient(135deg, rgba(250,204,21,0.52), rgba(161,98,7,0.72))', glass: true },
  { id: 'indigo-nebula-glass', label: 'Indigo Nebula Glass', swatch: 'linear-gradient(135deg, rgba(99,102,241,0.62), rgba(67,56,202,0.82))', glass: true },
  { id: 'chrome-mirror-glass', label: 'Chrome Mirror Glass', swatch: 'linear-gradient(135deg, rgba(203,213,225,0.5), rgba(100,116,139,0.7))', glass: true },
  { id: 'pearl-ivory-glass', label: 'Pearl Ivory Glass', swatch: 'linear-gradient(135deg, rgba(248,250,252,0.48), rgba(148,163,184,0.6))', glass: true }
];

const DEFAULT_FUTURISTIC_CHATLIST_BG = '/assets/images/chatlist-futuristic-bg.webp';

function normalizeChatlistBgUrl(rawUrl) {
  const clean = String(rawUrl || '').replace(/[\n\r\t]/g, '').trim();
  if (
    clean === '/assets/images/chatlist-futuristic-bg.jpg' ||
    clean === './assets/images/chatlist-futuristic-bg.jpg' ||
    clean === 'assets/images/chatlist-futuristic-bg.jpg'
  ) {
    return DEFAULT_FUTURISTIC_CHATLIST_BG;
  }
  return clean;
}

function resolveWallpaperCssUrl(rawUrl) {
  const clean = String(rawUrl || '').replace(/[\n\r\t]/g, '').trim();
  if (!clean) return '';
  if (/^(?:data:|blob:|https?:\/\/)/i.test(clean)) return clean;
  try {
    if (typeof window !== 'undefined' && window.location && window.location.href) {
      return new URL(clean, window.location.href).href;
    }
  } catch (_) {}
  if (clean.startsWith('./')) return `/${clean.slice(2)}`;
  return clean.startsWith('/') ? clean : `/${clean}`;
}

const CHATLIST_BUILT_IN_BACKDROPS = [
  { id: 'obsidian-futuristic', label: 'Obsidian Architecture', url: DEFAULT_FUTURISTIC_CHATLIST_BG },
  { id: 'emerald-aurora', label: 'Emerald Aurora', url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200"><defs><radialGradient id="g1" cx="20%" cy="18%" r="75%"><stop offset="0%" stop-color="#00ff88" stop-opacity="0.45"/><stop offset="55%" stop-color="#07222b" stop-opacity="0.88"/><stop offset="100%" stop-color="#040812"/></radialGradient><radialGradient id="g2" cx="85%" cy="78%" r="65%"><stop offset="0%" stop-color="#00d4ff" stop-opacity="0.38"/><stop offset="100%" stop-color="#040812" stop-opacity="0"/></radialGradient></defs><rect width="800" height="1200" fill="#040812"/><rect width="800" height="1200" fill="url(#g1)"/><rect width="800" height="1200" fill="url(#g2)"/></svg>') },
  { id: 'cyber-nebula', label: 'Cyber Nebula', url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200"><defs><radialGradient id="n1" cx="75%" cy="22%" r="70%"><stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.48"/><stop offset="100%" stop-color="#050814" stop-opacity="0"/></radialGradient><radialGradient id="n2" cx="15%" cy="75%" r="70%"><stop offset="0%" stop-color="#ec4899" stop-opacity="0.34"/><stop offset="100%" stop-color="#050814" stop-opacity="0"/></radialGradient></defs><rect width="800" height="1200" fill="#050814"/><rect width="800" height="1200" fill="url(#n1)"/><rect width="800" height="1200" fill="url(#n2)"/></svg>') },
  { id: 'ocean-prism', label: 'Deep Ocean Prism', url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200"><defs><linearGradient id="o1" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#031326"/><stop offset="45%" stop-color="#0b3b5c"/><stop offset="100%" stop-color="#06141f"/></linearGradient></defs><rect width="800" height="1200" fill="url(#o1)"/></svg>') },
  { id: 'crimson-silk', label: 'Crimson Silk', url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200"><defs><radialGradient id="c1" cx="30%" cy="25%" r="80%"><stop offset="0%" stop-color="#e11d48" stop-opacity="0.44"/><stop offset="100%" stop-color="#0b050d"/></radialGradient></defs><rect width="800" height="1200" fill="#0b050d"/><rect width="800" height="1200" fill="url(#c1)"/></svg>') }
];

export const APP_LIGHT_THEMES = [
  { id: 'light-theme-alabaster', mode: 'light', label: 'Alabaster Crisp', bg: '#f4f6f9', surface: '#ffffff', accent: '#0b6e5b', swatch: 'linear-gradient(135deg, #ffffff 0%, #e7ecf3 100%)' },
  { id: 'light-theme-cream', mode: 'light', label: 'Warm Cream', bg: '#faf6ee', surface: '#fffdf8', accent: '#8a4b14', swatch: 'linear-gradient(135deg, #fffdf8 0%, #f1e9d8 100%)' },
  { id: 'light-theme-ivory-linen', mode: 'light', label: 'Ivory Linen', bg: '#f7f4ec', surface: '#fdfbf6', accent: '#3d4e8a', swatch: 'linear-gradient(135deg, #fdfbf6 0%, #ece6d7 100%)' },
  { id: 'light-theme-mint-breeze', mode: 'light', label: 'Mint Breeze', bg: '#effaf5', surface: '#ffffff', accent: '#0b6d54', swatch: 'linear-gradient(135deg, #effaf5 0%, #dcf2e7 100%)' },
  { id: 'light-theme-glacier-sky', mode: 'light', label: 'Glacier Sky', bg: '#eff6fc', surface: '#ffffff', accent: '#13589e', swatch: 'linear-gradient(135deg, #eff6fc 0%, #dfecf8 100%)' },
  { id: 'light-theme-rose-pearl', mode: 'light', label: 'Rose Pearl', bg: '#fdf2f6', surface: '#ffffff', accent: '#9f1f54', swatch: 'linear-gradient(135deg, #fdf2f6 0%, #f7e1ea 100%)' },
  { id: 'light-theme-lavender-mist', mode: 'light', label: 'Lavender Mist', bg: '#f5f2fc', surface: '#ffffff', accent: '#5b34b0', swatch: 'linear-gradient(135deg, #f5f2fc 0%, #e8e1f7 100%)' },
  { id: 'light-theme-champagne-sand', mode: 'light', label: 'Champagne Sand', bg: '#f9f3ea', surface: '#fffdf9', accent: '#8c471c', swatch: 'linear-gradient(135deg, #f9f3ea 0%, #eee1cf 100%)' },
  { id: 'light-theme-sage-paper', mode: 'light', label: 'Sage Paper', bg: '#f2f6f2', surface: '#fcfefc', accent: '#2b6441', swatch: 'linear-gradient(135deg, #f2f6f2 0%, #e1ebe2 100%)' },
  { id: 'light-theme-porcelain', mode: 'light', label: 'Cool Porcelain', bg: '#f3f5fa', surface: '#ffffff', accent: '#1d4ed8', swatch: 'linear-gradient(135deg, #f3f5fa 0%, #e4e9f5 100%)' }
];

export const APP_DARK_THEMES = [
  { id: 'dark-theme-obsidian', mode: 'dark', label: 'Obsidian Emerald', bg: '#0a0f0d', surface: '#111715', accent: '#00e676', swatch: 'linear-gradient(135deg, #0a0f0d 0%, #161e1b 100%)' },
  { id: 'dark-theme-midnight-navy', mode: 'dark', label: 'Midnight Navy', bg: '#081022', surface: '#0f1a33', accent: '#38bdf8', swatch: 'linear-gradient(135deg, #081022 0%, #182647 100%)' },
  { id: 'dark-theme-oled-black', mode: 'dark', label: 'True OLED Black', bg: '#000000', surface: '#09090c', accent: '#22c55e', swatch: 'linear-gradient(135deg, #000000 0%, #14141b 100%)' },
  { id: 'dark-theme-emerald-nocturne', mode: 'dark', label: 'Emerald Nocturne', bg: '#061310', surface: '#0b1e19', accent: '#34d399', swatch: 'linear-gradient(135deg, #061310 0%, #132e27 100%)' },
  { id: 'dark-theme-graphite-slate', mode: 'dark', label: 'Graphite Slate', bg: '#12161f', surface: '#191f2c', accent: '#60a5fa', swatch: 'linear-gradient(135deg, #12161f 0%, #242d3f 100%)' },
  { id: 'dark-theme-deep-amethyst', mode: 'dark', label: 'Deep Amethyst', bg: '#0f091b', surface: '#171029', accent: '#a78bfa', swatch: 'linear-gradient(135deg, #0f091b 0%, #23183d 100%)' },
  { id: 'dark-theme-crimson-carbon', mode: 'dark', label: 'Crimson Carbon', bg: '#13090d', surface: '#1d0f15', accent: '#fb7185', swatch: 'linear-gradient(135deg, #13090d 0%, #2c1720 100%)' },
  { id: 'dark-theme-nordic-forest', mode: 'dark', label: 'Nordic Forest', bg: '#091410', surface: '#10201a', accent: '#2dd4bf', swatch: 'linear-gradient(135deg, #091410 0%, #193027 100%)' },
  { id: 'dark-theme-cyber-teal', mode: 'dark', label: 'Teal Matrix', bg: '#041316', surface: '#091e23', accent: '#22d3ee', swatch: 'linear-gradient(135deg, #041316 0%, #102e35 100%)' },
  { id: 'dark-theme-solar-bronze', mode: 'dark', label: 'Solar Bronze', bg: '#140e08', surface: '#1f160d', accent: '#f59e0b', swatch: 'linear-gradient(135deg, #140e08 0%, #2e2114 100%)' }
];

const ALL_APP_THEMES = [...APP_LIGHT_THEMES, ...APP_DARK_THEMES];
const DEFAULT_LIGHT_VARIANT = 'light-theme-alabaster';
const DEFAULT_DARK_VARIANT = 'dark-theme-obsidian';
let _isApplyingThemeVariant = false;

function safeGetStorage(key) {
  try { return localStorage.getItem(key); } catch (_) { return null; }
}

function safeSetStorage(key, value) {
  try { localStorage.setItem(key, value); } catch (_) {}
}

function resolveAppThemeObject(variantId) {
  if (variantId === 'light') {
    const saved = safeGetStorage('nex_light_variant') || DEFAULT_LIGHT_VARIANT;
    return ALL_APP_THEMES.find((t) => t.id === saved) || APP_LIGHT_THEMES[0];
  }
  if (variantId === 'dark') {
    const saved = safeGetStorage('nex_dark_variant') || DEFAULT_DARK_VARIANT;
    return ALL_APP_THEMES.find((t) => t.id === saved) || APP_DARK_THEMES[0];
  }
  if (typeof variantId === 'string') {
    const exact = ALL_APP_THEMES.find((t) => t.id === variantId);
    if (exact) return exact;
    if (variantId.startsWith('light-')) return APP_LIGHT_THEMES[0];
    if (variantId.startsWith('dark-')) return APP_DARK_THEMES[0];
  }
  let storedSettingsTheme = null;
  try {
    const raw = safeGetStorage('nexchat_settings');
    if (raw) storedSettingsTheme = JSON.parse(raw)?.theme || null;
  } catch (_) {}
  const darkPref = safeGetStorage('darkMode');
  const preferLight = storedSettingsTheme === 'light' || darkPref === 'false' ||
    (document.body && (document.body.classList.contains('light-mode') || document.body.classList.contains('light-theme')));
  if (preferLight) {
    const lightId = safeGetStorage('nex_light_variant') || DEFAULT_LIGHT_VARIANT;
    return APP_LIGHT_THEMES.find((t) => t.id === lightId) || APP_LIGHT_THEMES[0];
  }
  const darkId = safeGetStorage('nex_dark_variant') || safeGetStorage('nex_app_theme_variant') || DEFAULT_DARK_VARIANT;
  return ALL_APP_THEMES.find((t) => t.id === darkId) || APP_DARK_THEMES[0];
}

function syncThemeModeControls(mode, themeObj) {
  const isLight = mode === 'light';
  const darkCard = document.getElementById('themeCardDark');
  const lightCard = document.getElementById('themeCardLight');
  if (darkCard) darkCard.classList.toggle('active', !isLight);
  if (lightCard) lightCard.classList.toggle('active', isLight);

  const toggleBtn = document.getElementById('darkModeToggle');
  if (toggleBtn) {
    const icon = toggleBtn.querySelector('i');
    if (icon) icon.className = isLight ? 'fas fa-sun' : 'fas fa-moon';
  }
  const quickIcon = document.getElementById('settingsQuickThemeIcon');
  if (quickIcon) {
    quickIcon.className = isLight ? 'fas fa-sun' : 'fas fa-moon';
    quickIcon.style.color = themeObj?.accent || (isLight ? '#f59e0b' : '#38bdf8');
  }
  const settingsSwitch = document.getElementById('settingsThemeToggleSwitch');
  if (settingsSwitch) settingsSwitch.checked = !isLight;
  const themeLabel = document.getElementById('themeToggleTextLabel');
  if (themeLabel) themeLabel.textContent = isLight ? `Light: ${themeObj?.label || 'Light'}` : `Dark: ${themeObj?.label || 'Dark'}`;
  document.querySelectorAll('input[name="theme"]').forEach((radio) => {
    radio.checked = radio.value === (isLight ? 'light' : 'dark');
  });
}

function renderGalleryInto(containerId, list, activeId) {
  const host = document.getElementById(containerId);
  if (!host) return;
  if (!host.dataset.rendered || host.children.length !== list.length) {
    host.dataset.rendered = 'true';
    host.innerHTML = '';
    list.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'app-theme-swatch-btn';
      btn.dataset.appThemeVariant = t.id;
      btn.title = t.label;
      btn.innerHTML = `<span class="app-theme-swatch-preview" style="background:${t.swatch};"><span class="app-theme-swatch-dot" style="background:${t.accent};"></span></span><span class="app-theme-swatch-label">${t.label}</span>`;
      btn.addEventListener('click', () => {
        applyAppThemeVariant(t.id);
        if (typeof window.showNotif === 'function') {
          window.showNotif(`Theme: ${t.label}`, 'success', 1500);
        }
      });
      host.appendChild(btn);
    });
  }
  host.querySelectorAll('.app-theme-swatch-btn').forEach((btn) => {
    const isActive = btn.dataset.appThemeVariant === activeId;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

export function renderAppThemeGalleries(activeId) {
  const active = activeId || document.body?.dataset?.appTheme || safeGetStorage('nex_app_theme_variant') || DEFAULT_DARK_VARIANT;
  renderGalleryInto('appLightThemeGallery', APP_LIGHT_THEMES, active);
  renderGalleryInto('appDarkThemeGallery', APP_DARK_THEMES, active);
  renderGalleryInto('modalAppLightThemeGallery', APP_LIGHT_THEMES, active);
  renderGalleryInto('modalAppDarkThemeGallery', APP_DARK_THEMES, active);
}

export function applyAppThemeVariant(variantId, opts = {}) {
  const chosen = resolveAppThemeObject(variantId);
  if (_isApplyingThemeVariant) return chosen.id;
  _isApplyingThemeVariant = true;

  try {
    const body = document.body;
    if (body) {
      ALL_APP_THEMES.forEach((t) => {
        if (t.id !== chosen.id && body.classList.contains(t.id)) {
          body.classList.remove(t.id);
        }
      });
      const isLight = chosen.mode === 'light';
      if (body.classList.contains('light-mode') !== isLight) body.classList.toggle('light-mode', isLight);
      if (body.classList.contains('light-theme') !== isLight) body.classList.toggle('light-theme', isLight);
      if (body.classList.contains('dark-mode') !== !isLight) body.classList.toggle('dark-mode', !isLight);
      if (body.classList.contains('dark-theme') !== !isLight) body.classList.toggle('dark-theme', !isLight);
      const isOled = chosen.id === 'dark-theme-oled-black';
      if (body.classList.contains('oled-mode') !== isOled) body.classList.toggle('oled-mode', isOled);
      if (!body.classList.contains(chosen.id)) body.classList.add(chosen.id);
      if (body.dataset.appTheme !== chosen.id) body.dataset.appTheme = chosen.id;
      if (body.dataset.themeMode !== chosen.mode) body.dataset.themeMode = chosen.mode;
    }
    if (document.documentElement) {
      if (document.documentElement.style.colorScheme !== chosen.mode) {
        document.documentElement.style.colorScheme = chosen.mode;
      }
      if (document.documentElement.dataset.appTheme !== chosen.id) {
        document.documentElement.dataset.appTheme = chosen.id;
      }
    }

    safeSetStorage(chosen.mode === 'light' ? 'nex_light_variant' : 'nex_dark_variant', chosen.id);
    safeSetStorage('nex_app_theme_variant', chosen.id);
    safeSetStorage('darkMode', chosen.mode === 'light' ? 'false' : 'true');
    try {
      const parsed = JSON.parse(safeGetStorage('nexchat_settings') || '{}');
      parsed.theme = chosen.mode;
      safeSetStorage('nexchat_settings', JSON.stringify(parsed));
    } catch (_) {}

    if (!opts.fromApplyThemeMode && !opts.skipModeSync && typeof window.applyThemeMode === 'function') {
      try {
        window.applyThemeMode(chosen.mode, { fromAppThemeStudio: true });
      } catch (_) {}
      // Re-assert classes in case applyThemeMode touched body classes
      if (body && !body.classList.contains(chosen.id)) {
        body.classList.add(chosen.id);
      }
    }

    syncThemeModeControls(chosen.mode, chosen);
    renderAppThemeGalleries(chosen.id);
  } finally {
    _isApplyingThemeVariant = false;
  }

  return chosen.id;
}

const _fastDecodedImages = new Map();
const _preloadedWallpaperUrls = new Set();

function extractCssUrlValue(cssVal) {
  const raw = String(cssVal || '').trim();
  const match = raw.match(/^url\(\s*(['"]?)(.*?)\1\s*\)$/i);
  return match ? match[2] : raw;
}

function isWallpaperAlreadyPreloaded(resolvedUrl) {
  if (!resolvedUrl) return false;
  if (_preloadedWallpaperUrls.has(resolvedUrl)) return true;
  let targetPath = '';
  try {
    if (typeof window !== 'undefined' && window.location && window.location.href) {
      targetPath = new URL(resolvedUrl, window.location.href).pathname;
    }
  } catch (_) {}
  if (typeof document !== 'undefined' && document.head) {
    const links = document.head.querySelectorAll('link[rel="preload"][as="image"]');
    for (const link of links) {
      const href = link.getAttribute('href');
      if (!href) continue;
      if (resolveWallpaperCssUrl(href) === resolvedUrl) {
        _preloadedWallpaperUrls.add(resolvedUrl);
        return true;
      }
      if (targetPath) {
        try {
          if (new URL(href, window.location.href).pathname === targetPath) {
            _preloadedWallpaperUrls.add(resolvedUrl);
            return true;
          }
        } catch (_) {}
      }
    }
  }
  return false;
}

export function preloadImageEager(url) {
  if (!url || typeof url !== 'string' || typeof Image === 'undefined') return Promise.resolve(false);
  const clean = url.trim();
  if (!clean) return Promise.resolve(false);
  _preloadedWallpaperUrls.add(clean);
  // Skip eager offscreen bitmap decoding on low-end / default fast web mode to keep RAM tiny
  if (isLowEndMode()) return Promise.resolve(true);
  if (clean.startsWith('data:image/svg')) return Promise.resolve(true);
  if (_fastDecodedImages.has(clean)) return _fastDecodedImages.get(clean);
  if (_fastDecodedImages.size >= 8) {
    const oldestKey = _fastDecodedImages.keys().next().value;
    if (oldestKey) _fastDecodedImages.delete(oldestKey);
  }
  const p = new Promise((resolve) => {
    const img = new Image();
    try { img.fetchPriority = 'high'; } catch (_) {}
    img.decoding = 'async';
    img.onload = async () => {
      try { if (typeof img.decode === 'function') await img.decode(); } catch (_) {}
      resolve(true);
    };
    img.onerror = () => resolve(false);
    img.src = clean;
  });
  _fastDecodedImages.set(clean, p);
  return p;
}

export async function compressImageFileFast(file, maxDim = 1440, quality = 0.84) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objectUrl;
    });
    const w = img.naturalWidth || img.width || 1080;
    const h = img.naturalHeight || img.height || 1080;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    await preloadImageEager(dataUrl);
    return dataUrl;
  } finally {
    try { URL.revokeObjectURL(objectUrl); } catch (_) {}
  }
}

export function applyChatListGlassVars() {
  try {
    const lowEnd = isLowEndMode();
    const blur = lowEnd ? 0 : Math.min(28, Math.max(4, parseInt(localStorage.getItem('nex_chatlist_blur') || '16', 10) || 16));
    const alphaPct = Math.min(90, Math.max(18, parseInt(localStorage.getItem('nex_chatlist_opacity') || '56', 10) || 56));
    const dimPct = Math.min(85, Math.max(0, parseInt(localStorage.getItem('nex_chatlist_bg_dim') || '42', 10) || 42));
    const bgBlur = lowEnd ? 0 : Math.min(20, Math.max(0, parseInt(localStorage.getItem('nex_chatlist_bg_blur') || '0', 10) || 0));
    const cardStyle = localStorage.getItem('nex_chatlist_card_style') || 'frosted-cards';
    const specular = !lowEnd && (localStorage.getItem('nex_chatlist_specular') !== 'false');

    const root = document.documentElement;
    const nextBlur = `${blur}px`;
    const nextAlpha = (alphaPct / 100).toFixed(2);
    const nextDim = (dimPct / 100).toFixed(2);
    const nextBgBlur = `${bgBlur}px`;
    if (root.style.getPropertyValue('--nex-chatlist-blur') !== nextBlur) root.style.setProperty('--nex-chatlist-blur', nextBlur);
    if (root.style.getPropertyValue('--nex-chatlist-alpha') !== nextAlpha) root.style.setProperty('--nex-chatlist-alpha', nextAlpha);
    if (root.style.getPropertyValue('--nex-chatlist-bg-dim') !== nextDim) root.style.setProperty('--nex-chatlist-bg-dim', nextDim);
    if (root.style.getPropertyValue('--nex-chatlist-bg-blur') !== nextBgBlur) root.style.setProperty('--nex-chatlist-bg-blur', nextBgBlur);
    if (document.body.getAttribute('data-chatlist-card-style') !== cardStyle) {
      document.body.setAttribute('data-chatlist-card-style', cardStyle);
    }
    if (document.body.classList.contains('nex-chatlist-no-rim') !== !specular) {
      document.body.classList.toggle('nex-chatlist-no-rim', !specular);
    }

    syncControlsByIds({ blur, alphaPct, dimPct, bgBlur, cardStyle, specular });
  } catch (_) {}
}

function syncControlsByIds(vals) {
  const mapText = [
    ['chatListBlurValue', `${vals.blur}px`],
    ['chatListOpacityValue', `${vals.alphaPct}%`],
    ['chatListBgDimValue', `${vals.dimPct}%`],
    ['chatListBgBlurValue', `${vals.bgBlur}px`],
    ['modalChatListBlurVal', `${vals.blur}px`],
    ['modalChatListOpacityVal', `${vals.alphaPct}%`],
    ['modalChatListBgDimVal', `${vals.dimPct}%`]
  ];
  mapText.forEach(([id, txt]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  });
  const mapVal = [
    ['chatListBlurRange', String(vals.blur)],
    ['chatListOpacityRange', String(vals.alphaPct)],
    ['chatListBgDimRange', String(vals.dimPct)],
    ['chatListBgBlurRange', String(vals.bgBlur)],
    ['chatListCardStyleSelect', vals.cardStyle],
    ['modalChatListBlurRange', String(vals.blur)],
    ['modalChatListOpacityRange', String(vals.alphaPct)],
    ['modalChatListBgDimRange', String(vals.dimPct)],
    ['modalChatListCardStyleSelect', vals.cardStyle]
  ];
  mapVal.forEach(([id, v]) => {
    const el = document.getElementById(id);
    if (el && el.value !== v) el.value = v;
  });
  const chkSpec = document.getElementById('chkChatListSpecularRim');
  if (chkSpec) chkSpec.checked = vals.specular;
}

export async function applyChatListWallpaper(wallpaperUrl) {
  const listView = document.getElementById('chatListView');
  const previewStage = document.getElementById('chatListLivePreview');
  const modalPreview = document.getElementById('modalChatListLivePreview');
  const root = document.documentElement;

  if (wallpaperUrl) {
    const rawClean = normalizeChatlistBgUrl(wallpaperUrl);
    const cleanUrl = resolveWallpaperCssUrl(rawClean);
    const isSvg = cleanUrl.startsWith('data:image/svg');
    const nextCssUrl = `url("${cleanUrl}")`;

    const currentCssVal = root.style.getPropertyValue('--nex-chatlist-wallpaper');
    const currentResolved = resolveWallpaperCssUrl(extractCssUrlValue(currentCssVal));
    const matchesPrepaint = Boolean(currentResolved && currentResolved === cleanUrl);

    if (!matchesPrepaint && currentCssVal !== nextCssUrl) {
      root.style.setProperty('--nex-chatlist-wallpaper', nextCssUrl);
    }
    if (root.style.getPropertyValue('--nex-chatlist-wallpaper-size') !== 'cover') {
      root.style.setProperty('--nex-chatlist-wallpaper-size', 'cover');
    }
    if (root.style.getPropertyValue('--nex-chatlist-wallpaper-repeat') !== 'no-repeat') {
      root.style.setProperty('--nex-chatlist-wallpaper-repeat', 'no-repeat');
    }
    if (listView && !listView.classList.contains('has-chatlist-wallpaper')) {
      listView.classList.add('has-chatlist-wallpaper');
    }
    if (previewStage && previewStage.style.backgroundImage !== nextCssUrl) previewStage.style.backgroundImage = nextCssUrl;
    if (modalPreview && modalPreview.style.backgroundImage !== nextCssUrl) modalPreview.style.backgroundImage = nextCssUrl;
    if (!isSvg && !isWallpaperAlreadyPreloaded(cleanUrl)) void preloadImageEager(cleanUrl);
    try {
      const storedUrl = rawClean.startsWith('./') ? `/${rawClean.slice(2)}` : rawClean;
      if (localStorage.getItem('nex_chatlist_bg') !== storedUrl) {
        localStorage.setItem('nex_chatlist_bg', storedUrl);
      }
      localStorage.removeItem('nex_chatlist_bg_cleared');
    } catch (_) {}
  } else {
    root.style.removeProperty('--nex-chatlist-wallpaper');
    if (listView) listView.classList.remove('has-chatlist-wallpaper');
    if (previewStage) previewStage.style.backgroundImage = '';
    if (modalPreview) modalPreview.style.backgroundImage = '';
    try {
      localStorage.removeItem('nex_chatlist_bg');
      localStorage.setItem('nex_chatlist_bg_cleared', 'true');
    } catch (_) {}
  }
}

function normalizeChatListTemplateId(templateName) {
  if (typeof templateName !== 'string') return 'glass-studio';
  const clean = templateName.trim().toLowerCase();
  if (clean === 'glass') return 'glass-studio';
  if (clean === 'air-minimal') return 'minimal-air';
  const match = CHAT_LIST_TEMPLATES.find((t) => t.id === clean);
  return match ? match.id : 'glass-studio';
}

function getChatListTemplateMeta(templateId) {
  const id = normalizeChatListTemplateId(templateId);
  return CHAT_LIST_TEMPLATES.find((t) => t.id === id) || CHAT_LIST_TEMPLATES[0];
}

function syncChatListTemplateUI(template, opts = {}) {
  const meta = getChatListTemplateMeta(template);
  const active = meta.id;
  if (document.body) {
    document.body.classList?.remove?.('is-active', 'active');
    if (typeof document.body.removeAttribute === 'function') document.body.removeAttribute('aria-pressed');
  }
  if (document.documentElement) {
    document.documentElement.classList?.remove?.('is-active', 'active');
    if (typeof document.documentElement.removeAttribute === 'function') document.documentElement.removeAttribute('aria-pressed');
  }
  document.querySelectorAll('button[data-chatlist-template], [role="tab"][data-chatlist-template], .chatlist-template-pill[data-chatlist-template], .chatlist-template-card[data-chatlist-template]').forEach((btn) => {
    if (btn === document.body || btn === document.documentElement) return;
    const isMatch = btn.dataset.chatlistTemplate === active;
    btn.classList.toggle('is-active', isMatch);
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    if (btn.getAttribute('role') === 'tab') {
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    }
    if (isMatch && opts.userInitiated && btn.closest('#chatListTemplateBar') && typeof btn.scrollIntoView === 'function') {
      try {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      } catch (_) {}
    }
  });
  const topBtn = document.getElementById('chatListTemplateBtn');
  if (topBtn) {
    topBtn.dataset.currentTemplate = active;
    topBtn.setAttribute('aria-pressed', meta.usesGlassBackdrop ? 'true' : 'false');
    topBtn.title = `${meta.name} active — click to cycle Chat List templates`;
    const iconEl = topBtn.querySelector('i');
    if (iconEl) iconEl.className = meta.icon;
    const labelSpan = topBtn.querySelector('#chatListTemplateBtnLabel, .chatlist-template-label');
    if (labelSpan) {
      labelSpan.textContent = meta.name;
    } else if (!topBtn.dataset.preserveInnerHtml) {
      topBtn.innerHTML = `<i class="${meta.icon}"></i> <span id="chatListTemplateBtnLabel">${meta.name}</span>`;
    }
  }
  const nTplBtn = document.getElementById('chatListNTemplatesBtn');
  if (nTplBtn) {
    nTplBtn.dataset.currentTemplate = active;
    nTplBtn.title = `N-Templates (${meta.name}) — click to toggle 15 layout templates`;
    const labelSpan = nTplBtn.querySelector('#nTemplatesBtnLabel, .n-templates-label');
    if (labelSpan) {
      labelSpan.textContent = `N-Templates (${meta.name})`;
    }
  }
}

export function setChatListTemplate(templateName, opts = {}) {
  const meta = getChatListTemplateMeta(templateName);
  const template = meta.id;
  if (safeGetStorage('nex_chatlist_template') !== template) {
    safeSetStorage('nex_chatlist_template', template);
  }
  if (document.body && document.body.dataset.chatlistTemplate !== template) {
    document.body.dataset.chatlistTemplate = template;
  }
  if (document.documentElement && document.documentElement.dataset.chatlistTemplate !== template) {
    document.documentElement.dataset.chatlistTemplate = template;
  }

  if (!meta.usesGlassBackdrop) {
    const currentTheme = safeGetStorage('nex_chatlist_theme');
    if (currentTheme && currentTheme !== 'none') {
      safeSetStorage('nex_chatlist_saved_theme', currentTheme);
    } else if (!safeGetStorage('nex_chatlist_saved_theme')) {
      safeSetStorage('nex_chatlist_saved_theme', 'telegram-glass');
    }
  } else if (!opts.skipRestore) {
    const savedTheme = safeGetStorage('nex_chatlist_saved_theme') || safeGetStorage('nex_chatlist_theme');
    const restoreTheme = (savedTheme && savedTheme !== 'none') ? savedTheme : 'telegram-glass';
    applyChatListTheme(restoreTheme, { fromTemplateSwitch: true });
    const savedBg = normalizeChatlistBgUrl(safeGetStorage('nex_chatlist_bg'));
    const cleared = safeGetStorage('nex_chatlist_bg_cleared') === 'true';
    if (savedBg) applyChatListWallpaper(savedBg);
    else if (!cleared) applyChatListWallpaper(DEFAULT_FUTURISTIC_CHATLIST_BG);
  }

  syncChatListTemplateUI(template, opts);
  return template;
}

export function applyChatListTheme(themeId, opts = {}) {
  const chosen = themeId || safeGetStorage('nex_chatlist_theme') || 'telegram-glass';
  const targetCls = chosen && chosen !== 'none' ? `chatlist-theme-${chosen}` : '';
  CHATLIST_GLASS_THEMES.forEach((t) => {
    if (t.id === 'none') return;
    const cls = `chatlist-theme-${t.id}`;
    if (cls !== targetCls && document.body.classList.contains(cls)) {
      document.body.classList.remove(cls);
    }
  });
  if (chosen && chosen !== 'none') {
    if (targetCls && !document.body.classList.contains(targetCls)) {
      document.body.classList.add(targetCls);
    }
    safeSetStorage('nex_chatlist_saved_theme', chosen);
    const curTemplate = getChatListTemplateMeta(document.body?.dataset?.chatlistTemplate || safeGetStorage('nex_chatlist_template'));
    if (!opts.fromTemplateSwitch && !opts.preserveTemplate && !curTemplate.usesGlassBackdrop) {
      setChatListTemplate('glass-studio', { skipRestore: true });
    }
  }
  const sel = document.getElementById('chatListStyleSelect');
  if (sel && sel.value !== chosen) sel.value = chosen;
  renderChatListSwatches('glassChatListSwatches', chosen);
  renderChatListSwatches('modalGlassChatListSwatches', chosen);
  applyChatListGlassVars();
  safeSetStorage('nex_chatlist_theme', chosen);
}

function renderChatListSwatches(containerId, activeTheme) {
  const host = document.getElementById(containerId);
  if (!host) return;
  if (!host.dataset.rendered) {
    host.dataset.rendered = 'true';
    host.innerHTML = '';
    CHATLIST_GLASS_THEMES.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'glass-swatch-btn';
      btn.dataset.chatlistTheme = t.id;
      btn.title = t.label;
      btn.innerHTML = `<span class="glass-swatch-dot" style="background:${t.swatch}"></span><span class="glass-swatch-name">${t.label.replace(' Glass', '')}</span>`;
      btn.onclick = () => {
        applyChatListTheme(t.id);
        if (typeof window.showNotif === 'function') window.showNotif(`Chat list: ${t.label}`, 'success', 1500);
      };
      host.appendChild(btn);
    });
  }
  host.querySelectorAll('.glass-swatch-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.chatlistTheme === activeTheme);
  });
}

async function handleChatListPictureUpload(file) {
  if (!file) return;
  try {
    const fastDataUrl = await compressImageFileFast(file, 1440, 0.85);
    await applyChatListWallpaper(fastDataUrl);
    if (localStorage.getItem('nex_chatlist_theme') === 'none' || !localStorage.getItem('nex_chatlist_theme')) {
      applyChatListTheme('telegram-glass');
    }
    if (typeof window.showNotif === 'function') window.showNotif('Chat list picture applied!', 'success', 1800);
  } catch (err) {
    console.warn('[ChatListBackdrop] Compress notice:', err);
  }
}

export function setTypingFxStyle(style) {
  const chosen = style || localStorage.getItem('nex_typing_fx_style') || 'kinetic';
  try { localStorage.setItem('nex_typing_fx_style', chosen); } catch (_) {}
  const wrap = document.querySelector('#messageInputArea .message-input-wrapper') || document.querySelector('.message-input-wrapper');
  if (wrap) {
    wrap.classList.remove('nex-typing-fx-kinetic', 'nex-typing-fx-ripple', 'nex-typing-fx-matrix', 'nex-typing-fx-stealth');
    wrap.classList.add(`nex-typing-fx-${chosen}`);
  }
  const sel = document.getElementById('typingFxStyleSelect');
  if (sel && sel.value !== chosen) sel.value = chosen;
}

function spawnKeystrokeSpark(inputEl) {
  const style = localStorage.getItem('nex_typing_fx_style') || 'kinetic';
  if (style === 'stealth' || isLowEndMode()) return;
  if (typeof document !== 'undefined' && !document.documentElement.classList.contains('nex-glow-enabled')) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rect = inputEl.getBoundingClientRect();
  if (!rect || rect.width <= 0) return;

  const spark = document.createElement('span');
  spark.className = 'nex-keystroke-spark';
  const offsetX = Math.min(rect.width - 28, Math.max(24, (inputEl.value.length * 8) % (rect.width - 20)));
  spark.style.left = `${rect.left + offsetX}px`;
  spark.style.top = `${rect.top + 8}px`;
  spark.style.setProperty('--sx', `${Math.round((Math.random() - 0.5) * 26)}px`);
  document.body.appendChild(spark);
  setTimeout(() => spark.remove(), 500);
}

export function triggerMessageSendLaunchFx() {
  const sendBtn = document.getElementById('sendBtn');
  if (sendBtn) {
    sendBtn.classList.remove('nex-send-launched');
    void sendBtn.offsetWidth;
    sendBtn.classList.add('nex-send-launched');
  }
}

function bindFilterTabSwipeGestures() {
  const contactList = document.getElementById('contactList');
  if (!contactList || contactList.dataset.tabSwipeBound === 'true') return;
  contactList.dataset.tabSwipeBound = 'true';

  const FILTER_ORDER = ['all', 'syndicates', 'ai-bots', 'market', 'unread'];
  let sx = 0, sy = 0, tracking = false;

  contactList.addEventListener('touchstart', (e) => {
    if (!e.touches || e.touches.length !== 1) return;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    tracking = true;
  }, { passive: true });

  contactList.addEventListener('touchend', (e) => {
    if (!tracking || !e.changedTouches || !e.changedTouches[0]) return;
    tracking = false;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) < 76 || Math.abs(dx) < Math.abs(dy) * 1.8) return;

    const tabs = document.querySelectorAll('#chatFilterTabs .filter-tab[data-filter]');
    if (!tabs.length) return;
    const activeTab = document.querySelector('#chatFilterTabs .filter-tab.active[data-filter]');
    const currentFilter = activeTab?.dataset?.filter || 'all';
    const curIdx = Math.max(0, FILTER_ORDER.indexOf(currentFilter));
    const nextIdx = dx < 0
      ? Math.min(FILTER_ORDER.length - 1, curIdx + 1)
      : Math.max(0, curIdx - 1);
    if (nextIdx === curIdx) return;

    const targetFilter = FILTER_ORDER[nextIdx];
    const targetBtn = document.querySelector(`#chatFilterTabs .filter-tab[data-filter="${targetFilter}"]`);
    if (targetBtn) {
      contactList.classList.remove('nex-filter-swipe-left', 'nex-filter-swipe-right');
      void contactList.offsetWidth;
      contactList.classList.add(dx < 0 ? 'nex-filter-swipe-left' : 'nex-filter-swipe-right');
      targetBtn.click();
    }
  }, { passive: true });
}

function bindEdgeSwipeBackAndScrollPhysics() {
  const detailView = document.getElementById('chatDetailView');
  const messagesArea = document.getElementById('messages-area');

  if (detailView && detailView.dataset.edgeSwipeBound !== 'true') {
    detailView.dataset.edgeSwipeBound = 'true';
    let startX = 0, startY = 0, trackingEdge = false;
    let pendingDx = 0;
    let edgeMoveRaf = 0;

    detailView.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1 || isLowEndMode()) return;
      const touchX = e.touches[0].clientX;
      if (touchX <= 34 && detailView.style.display !== 'none') {
        trackingEdge = true;
        startX = touchX;
        startY = e.touches[0].clientY;
        detailView.style.transition = 'none';
      }
    }, { passive: true });

    detailView.addEventListener('touchmove', (e) => {
      if (!trackingEdge || !e.touches || e.touches.length !== 1) return;
      const dx = Math.max(0, e.touches[0].clientX - startX);
      const dy = Math.abs(e.touches[0].clientY - startY);
      if (dy > dx * 1.15 && dx < 24) {
        trackingEdge = false;
        if (edgeMoveRaf) {
          cancelAnimationFrame(edgeMoveRaf);
          edgeMoveRaf = 0;
        }
        detailView.style.transition = '';
        detailView.style.transform = '';
        return;
      }
      if (dx > 8) {
        pendingDx = Math.min(dx, window.innerWidth * 0.72);
        if (!edgeMoveRaf) {
          edgeMoveRaf = requestAnimationFrame(() => {
            edgeMoveRaf = 0;
            if (trackingEdge) {
              detailView.style.transform = `translate3d(${pendingDx}px, 0, 0)`;
            }
          });
        }
      }
    }, { passive: true });

    const finishEdge = (e) => {
      if (!trackingEdge) return;
      trackingEdge = false;
      if (edgeMoveRaf) {
        cancelAnimationFrame(edgeMoveRaf);
        edgeMoveRaf = 0;
      }
      const dx = e?.changedTouches?.[0] ? (e.changedTouches[0].clientX - startX) : 0;
      detailView.style.transition = isLowEndMode() ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
      if (dx >= 96 && typeof window.showChatListView === 'function') {
        if (isLowEndMode()) {
          detailView.style.transition = '';
          detailView.style.transform = '';
          window.showChatListView();
        } else {
          detailView.style.transform = `translate3d(${window.innerWidth}px, 0, 0)`;
          setTimeout(() => {
            detailView.style.transition = '';
            detailView.style.transform = '';
            window.showChatListView();
          }, 160);
        }
      } else {
        detailView.style.transform = '';
        setTimeout(() => { detailView.style.transition = ''; }, 240);
      }
    };
    detailView.addEventListener('touchend', finishEdge, { passive: true });
    detailView.addEventListener('touchcancel', finishEdge, { passive: true });
  }

  if (messagesArea && messagesArea.dataset.scrollPhysicsBound !== 'true') {
    messagesArea.dataset.scrollPhysicsBound = 'true';
    let lastY = messagesArea.scrollTop;
    let pillHideTimer = null;
    let lastDatePillCheckAt = 0;

    let datePill = document.getElementById('nexFloatingDatePill');
    if (!datePill) {
      datePill = document.createElement('div');
      datePill.id = 'nexFloatingDatePill';
      datePill.className = 'nex-floating-date-pill';
      document.body.appendChild(datePill);
    }

    const onScrollFrame = rafThrottle(() => {
      const curY = messagesArea.scrollTop;
      const vel = Math.max(-24, Math.min(24, curY - lastY));
      lastY = curY;

      const lowEnd = isLowEndMode();
      if (!lowEnd && Math.abs(vel) > 3 && document.body.classList.contains('in-conversation')) {
        const now = Date.now();
        if (now - lastDatePillCheckAt > 120) {
          lastDatePillCheckAt = now;
          const firstVisible = messagesArea.querySelector('.message-wrapper, .nex-msg-wrapper');
          datePill.textContent = firstVisible?.dataset?.dateLabel || 'Today';
        }
        datePill.classList.add('visible');
        clearTimeout(pillHideTimer);
        pillHideTimer = setTimeout(() => datePill.classList.remove('visible'), 1100);
      }
    });

    messagesArea.addEventListener('scroll', onScrollFrame, { passive: true });
  }
}

function bindComposerKeystrokeEffects() {
  const input = document.getElementById('message-input');
  if (!input || input.dataset.typingFxBound === 'true') return;
  input.dataset.typingFxBound = 'true';
  let idleTimer = null;

  input.addEventListener('input', () => {
    const wrap = input.closest('.message-input-wrapper');
    if (wrap) {
      wrap.classList.add('is-composing');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => wrap.classList.remove('is-composing'), 850);
    }
    spawnKeystrokeSpark(input);
  });

  const sendBtn = document.getElementById('sendBtn');
  if (sendBtn && sendBtn.dataset.launchFxBound !== 'true') {
    sendBtn.dataset.launchFxBound = 'true';
    sendBtn.addEventListener('click', () => triggerMessageSendLaunchFx(), { capture: true });
  }
  const msgForm = document.getElementById('message-form');
  if (msgForm && msgForm.dataset.launchFxBound !== 'true') {
    msgForm.dataset.launchFxBound = 'true';
    msgForm.addEventListener('submit', () => triggerMessageSendLaunchFx(), { capture: true });
  }
}

function bindStudioSettingsControls() {
  const settingsSel = document.getElementById('chatListStyleSelect');
  if (settingsSel && !settingsSel.dataset.bound) {
    settingsSel.dataset.bound = 'true';
    settingsSel.addEventListener('change', () => applyChatListTheme(settingsSel.value));
  }

  const cardSel = document.getElementById('chatListCardStyleSelect');
  if (cardSel && !cardSel.dataset.bound) {
    cardSel.dataset.bound = 'true';
    cardSel.addEventListener('change', () => {
      try { localStorage.setItem('nex_chatlist_card_style', cardSel.value); } catch (_) {}
      applyChatListGlassVars();
    });
  }

  const uploadBtn = document.getElementById('chatListWallpaperFileInput');
  if (uploadBtn && !uploadBtn.dataset.bound) {
    uploadBtn.dataset.bound = 'true';
    uploadBtn.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (f) await handleChatListPictureUpload(f);
      e.target.value = '';
    });
  }

  const useAvatarBtn = document.getElementById('chatListUseProfilePicBtn');
  if (useAvatarBtn && !useAvatarBtn.dataset.bound) {
    useAvatarBtn.dataset.bound = 'true';
    useAvatarBtn.addEventListener('click', () => {
      const rawAvatar = document.getElementById('myAvatar')?.src || localStorage.getItem('user_avatar') || window.myProfilePic || '';
      const isDefaultLogo = !rawAvatar || /logo\.jpg$/i.test(rawAvatar);
      const chosen = isDefaultLogo ? DEFAULT_FUTURISTIC_CHATLIST_BG : rawAvatar;
      applyChatListWallpaper(chosen);
      if (localStorage.getItem('nex_chatlist_theme') === 'none' || !localStorage.getItem('nex_chatlist_theme')) {
        applyChatListTheme('telegram-glass');
      }
      if (typeof window.showNotif === 'function') {
        window.showNotif(isDefaultLogo ? 'Applied Obsidian Futuristic backdrop (upload a profile photo anytime)!' : 'Applied profile picture to chat list!', 'success', 2000);
      }
    });
  }

  const browseWallpapersBtn = document.getElementById('chatListBrowseAllWallpapersBtn');
  if (browseWallpapersBtn && !browseWallpapersBtn.dataset.bound) {
    browseWallpapersBtn.dataset.bound = 'true';
    browseWallpapersBtn.addEventListener('click', () => {
      if (typeof window.openChatWallpaperPicker === 'function') {
        window.openChatWallpaperPicker(null, 'Chat List', false, 'chatlist');
      }
    });
  }

  const resetBgBtn = document.getElementById('chatListResetBgBtn');
  if (resetBgBtn && !resetBgBtn.dataset.bound) {
    resetBgBtn.dataset.bound = 'true';
    resetBgBtn.addEventListener('click', () => {
      applyChatListWallpaper(null);
      if (typeof window.showNotif === 'function') window.showNotif('Cleared chat list picture.', 'info', 1500);
    });
  }

  const sliders = [
    ['chatListBlurRange', 'nex_chatlist_blur'],
    ['chatListOpacityRange', 'nex_chatlist_opacity'],
    ['chatListBgDimRange', 'nex_chatlist_bg_dim'],
    ['chatListBgBlurRange', 'nex_chatlist_bg_blur']
  ];
  sliders.forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el && !el.dataset.bound) {
      el.dataset.bound = 'true';
      el.addEventListener('input', () => {
        try { localStorage.setItem(key, el.value); } catch (_) {}
        applyChatListGlassVars();
      });
    }
  });

  const chkRim = document.getElementById('chkChatListSpecularRim');
  if (chkRim && !chkRim.dataset.bound) {
    chkRim.dataset.bound = 'true';
    chkRim.addEventListener('change', () => {
      try { localStorage.setItem('nex_chatlist_specular', chkRim.checked ? 'true' : 'false'); } catch (_) {}
      applyChatListGlassVars();
    });
  }

  const typingSel = document.getElementById('typingFxStyleSelect');
  if (typingSel && !typingSel.dataset.bound) {
    typingSel.dataset.bound = 'true';
    typingSel.addEventListener('change', () => setTypingFxStyle(typingSel.value));
  }

  const quickBtn = document.getElementById('chatListCustomizeBtn');
  if (quickBtn && !quickBtn.dataset.bound) {
    quickBtn.dataset.bound = 'true';
    quickBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openChatListStudioModal();
    });
  }

  bindChatListTemplateControls();
  renderAppThemeGalleries();
}

function renderTemplateBarInto(bar) {
  if (!bar) return;
  if (bar.dataset.renderedTemplatesCount === String(CHAT_LIST_TEMPLATES.length)) return;
  bar.dataset.renderedTemplatesCount = String(CHAT_LIST_TEMPLATES.length);
  bar.innerHTML = '';

  CHAT_LIST_TEMPLATE_GROUPS.forEach((grp) => {
    const items = CHAT_LIST_TEMPLATES.filter((t) => t.group === grp.id);
    if (!items.length) return;
    const tag = document.createElement('span');
    tag.className = 'chatlist-template-group-tag';
    tag.textContent = grp.shortLabel;
    bar.appendChild(tag);

    items.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chatlist-template-pill';
      btn.setAttribute('role', 'tab');
      btn.dataset.chatlistTemplate = t.id;
      btn.title = `${t.name} — ${t.description}`;
      btn.innerHTML = `<span class="chatlist-template-dot" style="background:${t.accentPreview};"></span><i class="${t.icon}"></i><span>${t.name}</span>`;
      bar.appendChild(btn);
    });
  });

  if (bar.dataset.keyNavBound !== 'true') {
    bar.dataset.keyNavBound = 'true';
    bar.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      const pills = Array.from(bar.querySelectorAll('[data-chatlist-template]'));
      if (!pills.length) return;
      const curIdx = pills.indexOf(document.activeElement);
      if (curIdx === -1 && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      let nextIdx = 0;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % pills.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + pills.length) % pills.length;
      else if (e.key === 'End') nextIdx = pills.length - 1;
      const target = pills[nextIdx];
      if (target) {
        target.focus();
        setChatListTemplate(target.dataset.chatlistTemplate, { userInitiated: true });
      }
    });
  }
}

export function ensureChatListTemplateBar() {
  if (typeof document === 'undefined') return null;
  // Filter bar stays decluttered; users choose from all 15 templates inside Settings / Studio modal.
  const bar = document.getElementById('chatListTemplateBar');
  if (bar && bar.parentElement && bar.parentElement.id === 'chatFilterTabs') {
    bar.remove();
    return null;
  }
  return bar || null;
}

function renderTemplateCardsGrid(host) {
  if (!host) return;
  if (host.dataset.renderedTemplatesCount === String(CHAT_LIST_TEMPLATES.length)) return;
  host.dataset.renderedTemplatesCount = String(CHAT_LIST_TEMPLATES.length);
  host.classList.add('nex-template-gallery-groups');
  host.innerHTML = '';

  CHAT_LIST_TEMPLATE_GROUPS.forEach((grp) => {
    const items = CHAT_LIST_TEMPLATES.filter((t) => t.group === grp.id);
    if (!items.length) return;

    const section = document.createElement('div');
    section.className = 'nex-template-group-section';
    section.dataset.templateGroup = grp.id;

    const heading = document.createElement('div');
    heading.className = 'nex-template-group-heading';
    heading.innerHTML = `<span>${grp.label}</span><span>${items.length}</span>`;
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'nex-template-group-cards';

    items.forEach((t) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'chatlist-template-card';
      card.dataset.chatlistTemplate = t.id;
      card.title = t.description;
      card.innerHTML = `
        <div class="chatlist-template-card-top">
          <span class="chatlist-template-card-thumb" style="background:${t.accentPreview};"><i class="${t.icon}"></i></span>
          <span class="chatlist-template-card-tag">${t.tag}</span>
        </div>
        <div class="chatlist-template-card-title">${t.name}</div>
        <div class="chatlist-template-card-desc">${t.description}</div>
      `;
      grid.appendChild(card);
    });

    section.appendChild(grid);
    host.appendChild(section);
  });
}

function ensureSettingsTemplateControls() {
  const glassCard = document.getElementById('chatListGlassSettingsCard');
  if (!glassCard) return;

  const legacyRow = glassCard.querySelector('.chatlist-template-switcher-row');
  let grid = document.getElementById('chatListTemplateSettingsGrid');
  if (!grid) {
    grid = document.createElement('div');
    grid.id = 'chatListTemplateSettingsGrid';
    grid.className = 'chatlist-template-settings-grid';
    const previewStage = glassCard.querySelector('#chatListLivePreview');
    if (legacyRow && legacyRow.parentElement === glassCard) {
      legacyRow.insertAdjacentElement('afterend', grid);
    } else if (previewStage && previewStage.parentElement === glassCard) {
      glassCard.insertBefore(grid, previewStage);
    } else {
      glassCard.prepend(grid);
    }
  }
  if (legacyRow) {
    legacyRow.style.display = 'none';
  }
  renderTemplateCardsGrid(grid);
}

function bindChatListTemplateControls() {
  ensureChatListTemplateBar();
  ensureSettingsTemplateControls();

  if (typeof document !== 'undefined' && !document.documentElement.dataset.nexTemplateDelegated) {
    document.documentElement.dataset.nexTemplateDelegated = 'true';
    document.addEventListener('click', (e) => {
      const tplBtn = e.target?.closest?.('button[data-chatlist-template], [role="tab"][data-chatlist-template], .chatlist-template-pill[data-chatlist-template], .chatlist-template-card[data-chatlist-template]');
      if (tplBtn && tplBtn !== document.body && tplBtn !== document.documentElement) {
        e.preventDefault();
        const nextTpl = setChatListTemplate(tplBtn.dataset.chatlistTemplate, { userInitiated: true });
        const meta = getChatListTemplateMeta(nextTpl);
        if (typeof window.showNotif === 'function') {
          window.showNotif(`Chat list: ${meta.name}`, 'success', 1400);
        }
        return;
      }
      const nTplToggleBtn = e.target?.closest?.('#chatListNTemplatesBtn');
      if (nTplToggleBtn) {
        e.preventDefault();
        e.stopPropagation();
        const bar = document.getElementById('chatListTemplateBar');
        if (bar) {
          const isCurrentlyExpanded = bar.classList.contains('expanded') || bar.style.display === 'inline-flex';
          if (isCurrentlyExpanded) {
            bar.style.display = 'none';
            bar.classList.remove('expanded');
            nTplToggleBtn.setAttribute('aria-expanded', 'false');
            nTplToggleBtn.classList.remove('active');
            const chev = nTplToggleBtn.querySelector('.n-templates-chevron');
            if (chev) chev.style.transform = 'rotate(0deg)';
          } else {
            bar.style.display = 'inline-flex';
            bar.classList.add('expanded');
            nTplToggleBtn.setAttribute('aria-expanded', 'true');
            nTplToggleBtn.classList.add('active');
            const chev = nTplToggleBtn.querySelector('.n-templates-chevron');
            if (chev) chev.style.transform = 'rotate(180deg)';
            try {
              bar.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
            } catch (_) {}
          }
        }
        return;
      }
      const toggleBtn = e.target?.closest?.('#chatListTemplateBtn');
      if (toggleBtn) {
        e.preventDefault();
        e.stopPropagation();
        const cur = normalizeChatListTemplateId(document.body?.dataset?.chatlistTemplate || safeGetStorage('nex_chatlist_template') || 'glass-studio');
        const curIdx = CHAT_LIST_TEMPLATES.findIndex((t) => t.id === cur);
        const nextMeta = CHAT_LIST_TEMPLATES[(curIdx + 1) % CHAT_LIST_TEMPLATES.length] || CHAT_LIST_TEMPLATES[0];
        setChatListTemplate(nextMeta.id, { userInitiated: true });
        if (typeof window.showNotif === 'function') {
          window.showNotif(`Chat list: ${nextMeta.name}`, 'success', 1400);
        }
      }
    });
  }

  syncChatListTemplateUI(safeGetStorage('nex_chatlist_template') || 'glass-studio');
}

export function openChatListStudioModal() {
  ensureChatListTemplatesStylesheet();
  let modal = document.getElementById('chatListStudioModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'chatListStudioModal';
    modal.className = 'nex-chatlist-studio-backdrop';
    modal.innerHTML = `
      <div class="nex-chatlist-studio-sheet">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <h3 style="margin:0;font-size:17px;font-weight:800;display:flex;align-items:center;gap:8px;">
            <i class="fa-solid fa-wand-magic-sparkles" style="color:var(--nex-theme-accent,#00ff88);"></i>
            Chat List Templates &amp; Glass Studio
          </h3>
          <button type="button" id="closeChatListStudioBtn" class="wp-close-btn" style="background:var(--nex-theme-surface-2,rgba(255,255,255,0.08));border:1px solid var(--nex-theme-border,transparent);color:var(--nex-theme-text,#cbd5e1);width:44px;height:44px;min-width:44px;min-height:44px;border-radius:50%;cursor:pointer;" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <div id="modalChatListLivePreview" class="nex-chatlist-preview-stage" style="background-image:url('/assets/images/chatlist-futuristic-bg.webp');">
          <div class="nex-chatlist-preview-row">
            <img src="chronex-ai-avatar.webp" loading="lazy" decoding="async" class="nex-chatlist-preview-avatar" onerror="this.style.display='none'" alt="" />
            <div style="flex:1;min-width:0;">
              <div style="font-size:13px;font-weight:700;">Chronex AI</div>
              <div style="font-size:12px;opacity:0.85;">Live chat list template &amp; glass preview</div>
            </div>
            <span class="nex-preview-badge" style="background:var(--nex-theme-accent,#00ff88);color:var(--nex-theme-accent-fg,#041019);font-size:12px;font-weight:800;padding:2px 8px;border-radius:999px;">3</span>
          </div>
          <div class="nex-chatlist-preview-row">
            <span class="nex-chatlist-preview-avatar" style="display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#00ff88,#00d4ff);color:#041019;font-weight:800;font-size:12px;">G</span>
            <div style="flex:1;min-width:0;">
              <div style="font-size:13px;font-weight:700;">Group Syndicate</div>
              <div style="font-size:12px;color:var(--nex-theme-accent,#00ff88);">15 layouts • Light &amp; Dark ready</div>
            </div>
            <span style="font-size:12px;opacity:0.8;">Now</span>
          </div>
        </div>

        <div style="margin-bottom:12px;">
          <div style="font-size:12px;font-weight:700;color:var(--nex-theme-text-muted,#94a3b8);text-transform:uppercase;margin-bottom:6px;">15 Chat List Templates</div>
          <div id="modalChatListTemplateGrid" class="chatlist-template-settings-grid"></div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
          <label class="btn-primary" style="flex:1;min-width:120px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 12px;border-radius:12px;cursor:pointer;font-size:12px;font-weight:700;">
            <i class="fa-solid fa-image"></i> Upload Photo
            <input type="file" id="modalChatListPicInput" accept="image/*" style="display:none;" />
          </label>
          <button type="button" id="modalChatListBrowseWallpapersBtn" class="btn-secondary" style="flex:1;min-width:130px;min-height:44px;padding:9px 12px;border-radius:12px;font-size:12px;font-weight:700;background:var(--nex-theme-active,rgba(0,255,136,0.16));border:1px solid var(--nex-theme-border,rgba(0,255,136,0.45));color:var(--nex-theme-accent,#00ff88);">
            <i class="fa-solid fa-palette"></i> 84+ Wallpapers
          </button>
          <button type="button" id="modalChatListUseAvatarBtn" class="btn-secondary" style="flex:1;min-width:120px;min-height:44px;padding:9px 12px;border-radius:12px;font-size:12px;font-weight:700;">
            <i class="fa-solid fa-user-astronaut"></i> Profile Pic
          </button>
          <button type="button" id="modalChatListClearPicBtn" class="btn-secondary" style="min-width:44px;min-height:44px;padding:9px 12px;border-radius:12px;font-size:12px;" title="Remove Backdrop">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>

        <div style="margin-bottom:10px;">
          <div style="font-size:12px;font-weight:700;color:var(--nex-theme-text-muted,#94a3b8);text-transform:uppercase;margin-bottom:6px;">Instant Built-In Backdrops</div>
          <div id="modalChatListPresetBackdrops" style="display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;"></div>
        </div>

        <div style="margin-bottom:10px;">
          <div style="font-size:12px;font-weight:700;color:var(--nex-theme-text-muted,#94a3b8);text-transform:uppercase;margin-bottom:4px;">20 Frosted Glassmorphism Row Styles</div>
          <div id="modalGlassChatListSwatches" class="nex-chatlist-swatch-grid"></div>
        </div>

        <div style="margin-bottom:10px;">
          <div style="font-size:12px;font-weight:700;color:var(--nex-theme-text-muted,#94a3b8);text-transform:uppercase;margin-bottom:4px;">10 Light Mode App Themes</div>
          <div id="modalAppLightThemeGallery" class="app-theme-gallery-grid"></div>
        </div>

        <div style="margin-bottom:10px;">
          <div style="font-size:12px;font-weight:700;color:var(--nex-theme-text-muted,#94a3b8);text-transform:uppercase;margin-bottom:4px;">10 Dark Mode App Themes</div>
          <div id="modalAppDarkThemeGallery" class="app-theme-gallery-grid"></div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px;">
          <div>
            <label style="font-size:12px;font-weight:600;">Card Shape</label>
            <select id="modalChatListCardStyleSelect" class="settings-select" style="margin-top:4px;">
              <option value="frosted-cards">Frosted Cards</option>
              <option value="prism-trim">Prism Neon Trim</option>
              <option value="ultra-clear">Ultra Clear Film</option>
              <option value="aurora-pills">Aurora Pill Rows</option>
            </select>
          </div>
          <div>
            <label style="font-size:12px;font-weight:600;">Frosted Blur: <span id="modalChatListBlurVal">16px</span></label>
            <input type="range" id="modalChatListBlurRange" min="6" max="28" step="2" value="16" class="settings-input" style="width:100%;" />
          </div>
          <div>
            <label style="font-size:12px;font-weight:600;">Row Glass Opacity: <span id="modalChatListOpacityVal">56%</span></label>
            <input type="range" id="modalChatListOpacityRange" min="20" max="88" step="4" value="56" class="settings-input" style="width:100%;" />
          </div>
          <div>
            <label style="font-size:12px;font-weight:600;">Backdrop Dim: <span id="modalChatListBgDimVal">42%</span></label>
            <input type="range" id="modalChatListBgDimRange" min="0" max="85" step="5" value="42" class="settings-input" style="width:100%;" />
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const presetRow = modal.querySelector('#modalChatListPresetBackdrops');
    CHATLIST_BUILT_IN_BACKDROPS.forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-secondary';
      btn.style.cssText = 'min-width:94px;min-height:44px;border-radius:10px;font-size:12px;font-weight:700;background-size:cover;color:#fff;text-shadow:0 1px 4px #000;flex-shrink:0;';
      btn.style.backgroundImage = `url("${resolveWallpaperCssUrl(b.url)}")`;
      btn.textContent = b.label;
      btn.onclick = () => {
        applyChatListWallpaper(b.url);
        if (localStorage.getItem('nex_chatlist_theme') === 'none' || !localStorage.getItem('nex_chatlist_theme')) {
          applyChatListTheme('telegram-glass');
        }
      };
      presetRow.appendChild(btn);
    });

    modal.querySelector('#closeChatListStudioBtn').onclick = () => modal.classList.remove('open');
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });
    modal.querySelector('#modalChatListPicInput').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (f) await handleChatListPictureUpload(f);
      e.target.value = '';
    });
    modal.querySelector('#modalChatListBrowseWallpapersBtn').onclick = () => {
      modal.classList.remove('open');
      if (typeof window.openChatWallpaperPicker === 'function') {
        window.openChatWallpaperPicker(null, 'Chat List', false, 'chatlist');
      }
    };
    modal.querySelector('#modalChatListUseAvatarBtn').onclick = () => {
      const rawAvatar = document.getElementById('myAvatar')?.src || localStorage.getItem('user_avatar') || window.myProfilePic || '';
      const isDefaultLogo = !rawAvatar || /logo\.jpg$/i.test(rawAvatar);
      applyChatListWallpaper(isDefaultLogo ? DEFAULT_FUTURISTIC_CHATLIST_BG : rawAvatar);
      if (localStorage.getItem('nex_chatlist_theme') === 'none' || !localStorage.getItem('nex_chatlist_theme')) {
        applyChatListTheme('telegram-glass');
      }
    };
    modal.querySelector('#modalChatListClearPicBtn').onclick = () => applyChatListWallpaper(null);

    modal.querySelector('#modalChatListCardStyleSelect').addEventListener('change', (e) => {
      try { localStorage.setItem('nex_chatlist_card_style', e.target.value); } catch (_) {}
      applyChatListGlassVars();
    });
    [
      ['modalChatListBlurRange', 'nex_chatlist_blur'],
      ['modalChatListOpacityRange', 'nex_chatlist_opacity'],
      ['modalChatListBgDimRange', 'nex_chatlist_bg_dim']
    ].forEach(([id, key]) => {
      modal.querySelector(`#${id}`).addEventListener('input', (e) => {
        try { localStorage.setItem(key, e.target.value); } catch (_) {}
        applyChatListGlassVars();
      });
    });
  }

  const savedBg = normalizeChatlistBgUrl(safeGetStorage('nex_chatlist_bg'));
  const cleared = safeGetStorage('nex_chatlist_bg_cleared') === 'true';
  const effectiveBg = savedBg ? resolveWallpaperCssUrl(savedBg) : (!cleared ? resolveWallpaperCssUrl(DEFAULT_FUTURISTIC_CHATLIST_BG) : '');
  const prev = modal.querySelector('#modalChatListLivePreview');
  if (prev) prev.style.backgroundImage = effectiveBg ? `url("${effectiveBg}")` : '';
  const activeChatListTheme = safeGetStorage('nex_chatlist_theme') || safeGetStorage('nex_chatlist_saved_theme') || 'telegram-glass';
  renderTemplateCardsGrid(modal.querySelector('#modalChatListTemplateGrid'));
  renderChatListSwatches('modalGlassChatListSwatches', activeChatListTheme);
  renderAppThemeGalleries();
  syncChatListTemplateUI(safeGetStorage('nex_chatlist_template') || 'glass-studio');
  applyChatListGlassVars();
  modal.classList.add('open');
}

function exposeStudioGlobals() {
  if (typeof window === 'undefined') return;
  window.APP_LIGHT_THEMES = APP_LIGHT_THEMES;
  window.APP_DARK_THEMES = APP_DARK_THEMES;
  window.CHAT_LIST_TEMPLATES = CHAT_LIST_TEMPLATES;
  window.NEW_CHAT_LIST_TEMPLATES = NEW_CHAT_LIST_TEMPLATES;
  window.APPLE_CHAT_LIST_TEMPLATES = APPLE_CHAT_LIST_TEMPLATES;
  window.SAMSUNG_CHAT_LIST_TEMPLATES = SAMSUNG_CHAT_LIST_TEMPLATES;
  window.applyAppThemeVariant = applyAppThemeVariant;
  window.setChatListTemplate = setChatListTemplate;
  window.NexChatExperienceStudio = {
    openChatListStudioModal,
    applyChatListTheme,
    applyChatListWallpaper,
    setTypingFxStyle,
    triggerMessageSendLaunchFx,
    preloadImageEager,
    APP_LIGHT_THEMES,
    APP_DARK_THEMES,
    CHAT_LIST_TEMPLATES,
    NEW_CHAT_LIST_TEMPLATES,
    APPLE_CHAT_LIST_TEMPLATES,
    SAMSUNG_CHAT_LIST_TEMPLATES,
    applyAppThemeVariant,
    setChatListTemplate,
    renderAppThemeGalleries,
    ensureChatListTemplateBar,
    initChatExperienceStudio
  };
}

exposeStudioGlobals();

export function initChatExperienceStudio() {
  ensureChatListTemplatesStylesheet();
  const savedTemplate = safeGetStorage('nex_chatlist_template') || 'glass-studio';
  applyChatListTheme(safeGetStorage('nex_chatlist_theme') || 'telegram-glass', { preserveTemplate: true });
  const savedBg = normalizeChatlistBgUrl(safeGetStorage('nex_chatlist_bg'));
  const cleared = safeGetStorage('nex_chatlist_bg_cleared') === 'true';
  if (savedBg) void applyChatListWallpaper(savedBg);
  else if (!cleared) void applyChatListWallpaper(DEFAULT_FUTURISTIC_CHATLIST_BG);
  setChatListTemplate(savedTemplate, { skipRestore: true });
  setTypingFxStyle(safeGetStorage('nex_typing_fx_style') || 'kinetic');
  applyAppThemeVariant(null, { skipModeSync: true });
  if (document.documentElement) {
    document.documentElement.classList.remove('nex-prepaint-lock');
  }
  bindFilterTabSwipeGestures();
  bindEdgeSwipeBackAndScrollPhysics();
  bindComposerKeystrokeEffects();
  bindStudioSettingsControls();
  let _studioSettingsRendered = false;
  const ensureStudioSettingsDomRendered = () => {
    if (_studioSettingsRendered) return;
    _studioSettingsRendered = true;
    renderAppThemeGalleries();
    renderChatListSwatches('glassChatListSwatches', safeGetStorage('nex_chatlist_theme') || safeGetStorage('nex_chatlist_saved_theme') || 'telegram-glass');
  };
  document.addEventListener('click', (e) => {
    if (e.target?.closest?.('#settingsBtn, #settingsBtnMobile, [data-settings-tab], .settings-nav-tab')) {
      ensureStudioSettingsDomRendered();
    }
  }, { capture: true, passive: true });
  const _armSettingsGalleryWarmup = () => {
    setTimeout(() => {
      const runIfQuiet = () => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const lastTap = window.__nexLastTapAt || 0;
        if (lastTap && (now - lastTap) < 700) {
          setTimeout(runIfQuiet, 700);
          return;
        }
        ensureStudioSettingsDomRendered();
      };
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(runIfQuiet, { timeout: 5500 });
      } else {
        runIfQuiet();
      }
    }, 5000);
  };
  if (document.readyState === 'complete') _armSettingsGalleryWarmup();
  else window.addEventListener('load', _armSettingsGalleryWarmup, { once: true });
  exposeStudioGlobals();
  if (typeof window !== 'undefined' && !window._nexStudioLowEndBound) {
    window._nexStudioLowEndBound = true;
    window.addEventListener('nex:low-end:change', () => applyChatListGlassVars());
  }
}

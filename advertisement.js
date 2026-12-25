import { marketGeoCdn, SUPPORTED_COUNTRIES } from './src/js/market-geo-cdn.js';
import { validateVideoDuration, isVideoCandidate } from './src/js/video-pipeline.js';

let auth = null;
let db = null;
let onAuthStateChangedFn = null;
let collectionFn = null;
let addDocFn = null;
let getDocsFn = null;
let queryFn = null;
let whereFn = null;
let deleteDocFn = null;
let docFn = null;
let updateDocFn = null;
let getDocFn = null;
let serverTimestampFn = null;
let uploadAnyMediaFn = null;

let _firebaseInitPromise = null;
let _firebaseInitFailed = false;
let _authListenerBound = false;
let _adsLoadPromise = null;
let _initialLoadStarted = false;
let _expiryIntervalId = null;

let currentUser = null;
let currentView = 'browse'; // 'browse' (default), 'upload', 'myads', 'cart', 'detail'
let cartItems = [];
let allAds = [];
let selectedCategory = '';
let searchTerm = '';
let currentDetailAd = null;
let userUID = null;
let userUsername = null;
let userEmail = null;
let userTokens = 0;

if (typeof window !== 'undefined') {
  window.__nexMarketBooted = true;
}

function isEmbeddedMarket() {
  try {
    return new URLSearchParams(window.location.search).get('embedded') === '1' || window.self !== window.top;
  } catch (_) {
    return window.self !== window.top;
  }
}

function postParentMessage(payload) {
  if (!isEmbeddedMarket() || !window.parent || window.parent === window) return;
  try {
    const targetOrigin = (window.location.origin && window.location.origin !== 'null')
      ? window.location.origin
      : '*';
    window.parent.postMessage(payload, targetOrigin);
  } catch (_) {
    try {
      window.parent.postMessage(payload, '*');
    } catch (_2) {}
  }
}

function notifyParentRouteReady() {
  if (typeof window !== 'undefined' && typeof window.__nexMarketNotifyReady === 'function') {
    window.__nexMarketNotifyReady();
    return;
  }
  postParentMessage({ type: 'nex:route-ready', route: 'marketplace' });
}

function navigateBackToChat() {
  if (isEmbeddedMarket()) {
    postParentMessage({ type: 'nex:route-back', route: 'marketplace' });
    return;
  }
  window.location.href = 'chat.html';
}

function openSellerChat(sellerUID, sellerUsername, productName) {
  if (!sellerUID) return;
  try {
    sessionStorage.setItem('targetUserUID', sellerUID);
    sessionStorage.setItem('targetUsername', sellerUsername || 'Seller');
    sessionStorage.setItem('productName', productName || '');
    sessionStorage.setItem('fromAdvertisement', 'true');
  } catch (_) {}

  const qs = new URLSearchParams();
  qs.set('chatWith', sellerUID);
  qs.set('chatName', sellerUsername || 'Seller');
  qs.set('product', productName || '');
  try {
    const parentParams = new URLSearchParams(window.location.search);
    if (parentParams.get('test_auth') === 'true') {
      qs.set('test_auth', 'true');
    }
  } catch (_) {}
  const targetUrl = `chat.html?${qs.toString()}`;

  if (isEmbeddedMarket()) {
    postParentMessage({
      type: 'nex:open-chat',
      route: 'marketplace',
      chatWith: sellerUID,
      chatName: sellerUsername || 'Seller',
      product: productName || ''
    });
    setTimeout(() => {
      try {
        if (window.top && window.top !== window) {
          window.top.location.href = targetUrl;
          return;
        }
      } catch (_) {}
      postParentMessage({ type: 'nex:route-back', route: 'marketplace' });
    }, 400);
    return;
  }

  setTimeout(() => {
    window.location.href = targetUrl;
  }, 400);
}

function withTimeout(promise, ms, label = 'Request') {
  let timerId = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timerId = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    })
  ]).finally(() => {
    if (timerId !== null) clearTimeout(timerId);
  });
}

function parseAdExpiry(expiresAt) {
  if (!expiresAt) return null;
  let d = null;
  if (typeof expiresAt.toDate === 'function') {
    d = expiresAt.toDate();
  } else if (typeof expiresAt.seconds === 'number') {
    d = new Date(expiresAt.seconds * 1000);
  } else if (expiresAt instanceof Date) {
    d = expiresAt;
  } else if (typeof expiresAt === 'number' || typeof expiresAt === 'string') {
    d = new Date(expiresAt);
  }
  if (!d || Number.isNaN(d.getTime())) return null;
  return d;
}

function getRemainingHours(expiresAt) {
  const exp = parseAdExpiry(expiresAt);
  if (!exp) return null;
  const diffMs = exp.getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / 3600000));
}

// ============================================================
// THEME ENGINE SYNC (10 LIGHT + 10 DARK + OLED MODES)
// ============================================================
const MARKET_LIGHT_THEMES = {
  'light-theme-alabaster': '#f4f6f9',
  'light-theme-cream': '#faf6ee',
  'light-theme-ivory-linen': '#f7f4ec',
  'light-theme-mint-breeze': '#effaf5',
  'light-theme-glacier-sky': '#eff6fc',
  'light-theme-rose-pearl': '#fdf2f6',
  'light-theme-lavender-mist': '#f5f2fc',
  'light-theme-champagne-sand': '#f9f3ea',
  'light-theme-sage-paper': '#f2f6f2',
  'light-theme-porcelain': '#f3f5fa'
};

const MARKET_DARK_THEMES = {
  'dark-theme-obsidian': '#0b0d14',
  'dark-theme-midnight-navy': '#081022',
  'dark-theme-oled-black': '#000000',
  'dark-theme-emerald-nocturne': '#061310',
  'dark-theme-graphite-slate': '#12161f',
  'dark-theme-deep-amethyst': '#0f091b',
  'dark-theme-crimson-carbon': '#13090d',
  'dark-theme-nordic-forest': '#091410',
  'dark-theme-cyber-teal': '#041316',
  'dark-theme-solar-bronze': '#140e08'
};

const ALL_MARKET_THEME_CLASSES = [
  ...Object.keys(MARKET_LIGHT_THEMES),
  ...Object.keys(MARKET_DARK_THEMES)
];

const THEME_STORAGE_KEYS = new Set([
  'darkMode',
  'nexchat_settings',
  'nex_light_variant',
  'nex_dark_variant',
  'nex_app_theme_variant',
  'nexchat_accent_theme'
]);

function safeGetThemeStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

function safeSetThemeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (_) {}
}

function resolveMarketThemeState() {
  let settingsTheme = null;
  try {
    const raw = safeGetThemeStorage('nexchat_settings');
    if (raw) settingsTheme = JSON.parse(raw)?.theme || null;
  } catch (_) {}

  const darkPref = safeGetThemeStorage('darkMode');
  const appVariant = safeGetThemeStorage('nex_app_theme_variant');
  const isLight = settingsTheme === 'light' ||
    (settingsTheme !== 'dark' && (darkPref === 'false' || (darkPref !== 'true' && typeof appVariant === 'string' && appVariant.startsWith('light-theme-'))));

  if (isLight) {
    const candidate = safeGetThemeStorage('nex_light_variant') ||
      (appVariant && MARKET_LIGHT_THEMES[appVariant] ? appVariant : 'light-theme-alabaster');
    const variant = MARKET_LIGHT_THEMES[candidate] ? candidate : 'light-theme-alabaster';
    return { mode: 'light', variant, bg: MARKET_LIGHT_THEMES[variant], oled: false, hasExplicit: true };
  }

  const explicitDark = safeGetThemeStorage('nex_dark_variant') ||
    (appVariant && MARKET_DARK_THEMES[appVariant] ? appVariant : '');
  const hasExplicit = Boolean(explicitDark && MARKET_DARK_THEMES[explicitDark]);
  const variant = hasExplicit ? explicitDark : 'dark-theme-obsidian';
  const bg = hasExplicit ? MARKET_DARK_THEMES[variant] : '#0a0f0d';
  return { mode: 'dark', variant, bg, oled: variant === 'dark-theme-oled-black', hasExplicit };
}

function applyThemeClassesToTarget(el, state) {
  if (!el || !el.classList) return;
  ALL_MARKET_THEME_CLASSES.forEach((cls) => el.classList.remove(cls));
  const isLight = state.mode === 'light';
  el.classList.toggle('light-mode', isLight);
  el.classList.toggle('light-theme', isLight);
  el.classList.toggle('dark-mode', !isLight);
  el.classList.toggle('dark-theme', !isLight);
  el.classList.toggle('oled-mode', !!state.oled);
  if (state.hasExplicit) {
    el.classList.add(state.variant);
  }
  el.dataset.appTheme = state.hasExplicit ? state.variant : 'default-dark';
  el.dataset.themeMode = state.mode;
}

function syncMarketTheme() {
  if (typeof document === 'undefined') return null;
  const state = resolveMarketThemeState();
  const isEmbedded = isEmbeddedMarket();
  const root = document.documentElement;
  if (root) {
    applyThemeClassesToTarget(root, state);
    root.style.colorScheme = state.mode;
    root.style.backgroundColor = state.bg;
    root.classList.toggle('is-embedded', isEmbedded);
    if (!state.hasExplicit && state.mode === 'dark') {
      root.style.setProperty('--nex-theme-bg-app', '#0a0f0d');
    } else {
      root.style.removeProperty('--nex-theme-bg-app');
    }
  }
  if (document.body) {
    applyThemeClassesToTarget(document.body, state);
    document.body.style.backgroundColor = state.bg;
    document.body.classList.toggle('is-embedded', isEmbedded);
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', state.bg);
  return state;
}

function toggleMarketThemeMode() {
  const current = resolveMarketThemeState();
  const nextMode = current.mode === 'light' ? 'dark' : 'light';
  const nextVariant = nextMode === 'light'
    ? (safeGetThemeStorage('nex_light_variant') || 'light-theme-alabaster')
    : (safeGetThemeStorage('nex_dark_variant') || 'dark-theme-obsidian');

  safeSetThemeStorage('darkMode', nextMode === 'light' ? 'false' : 'true');
  safeSetThemeStorage('nex_app_theme_variant', nextVariant);
  try {
    const parsed = JSON.parse(safeGetThemeStorage('nexchat_settings') || '{}');
    parsed.theme = nextMode;
    safeSetThemeStorage('nexchat_settings', JSON.stringify(parsed));
  } catch (_) {}

  return syncMarketTheme();
}

syncMarketTheme();

if (typeof window !== 'undefined') {
  window.syncMarketTheme = syncMarketTheme;
  window.toggleMarketThemeMode = toggleMarketThemeMode;
  window.addEventListener('storage', (e) => {
    if (!e || e.key === null || THEME_STORAGE_KEYS.has(e.key)) {
      syncMarketTheme();
    }
  });
  window.addEventListener('pageshow', () => syncMarketTheme());
  window.addEventListener('focus', () => syncMarketTheme());
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncMarketTheme();
  });
}

// Token Duration Plans
const DURATION_PLANS = {
  '48': { hours: 48, tokens: 100, label: '48 Hours' },
  '72': { hours: 72, tokens: 150, label: '72 Hours (3 Days)' },
  '144': { hours: 144, tokens: 300, label: '144 Hours (6 Days)' },
  '168': { hours: 168, tokens: 350, label: '168 Hours (7 Days)' }
};

// Category Emojis Map
const CATEGORY_MAP = {
  'electronics': { icon: 'fa-mobile-screen', label: 'Electronics' },
  'clothing': { icon: 'fa-shirt', label: 'Fashion' },
  'gaming': { icon: 'fa-gamepad', label: 'Gaming' },
  'services': { icon: 'fa-wrench', label: 'Services' },
  'books': { icon: 'fa-book', label: 'Books' },
  'food': { icon: 'fa-utensils', label: 'Food' },
  'furniture': { icon: 'fa-couch', label: 'Home' },
  'other': { icon: 'fa-box', label: 'Other' }
};

// ============================================================
// FORMAT TOKEN BALANCE
// ============================================================
function formatBalanceDisplay(amount) {
  const num = Number(amount || 0);
  if (isNaN(num) || !isFinite(num) || num < 0) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function escapeHtml(t) {
  const m = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
  return t ? String(t).replace(/[&<>"']/g, x => m[x]) : '';
}

// ============================================================
// FIREBASE BACKEND INITIALIZATION & AUTH STATE (WITH ERROR BOUNDARY)
// ============================================================
async function initFirebaseBackend(forceRetry = false) {
  if (db && auth && getDocsFn && queryFn && collectionFn && !forceRetry) {
    return true;
  }
  if (_firebaseInitPromise && !forceRetry) {
    return _firebaseInitPromise;
  }
  if (forceRetry) {
    _firebaseInitFailed = false;
  }

  _firebaseInitPromise = (async () => {
    try {
      const [cfgMod, authMod, fsMod] = await withTimeout(
        Promise.all([
          import('./firebase-config.js'),
          import('https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js'),
          import('https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js')
        ]),
        6500,
        'Firebase SDK import'
      );

      auth = cfgMod.auth;
      db = cfgMod.db;
      onAuthStateChangedFn = authMod.onAuthStateChanged;
      collectionFn = fsMod.collection;
      addDocFn = fsMod.addDoc;
      getDocsFn = fsMod.getDocs;
      queryFn = fsMod.query;
      whereFn = fsMod.where;
      deleteDocFn = fsMod.deleteDoc;
      docFn = fsMod.doc;
      updateDocFn = fsMod.updateDoc;
      getDocFn = fsMod.getDoc;
      serverTimestampFn = fsMod.serverTimestamp;
      _firebaseInitFailed = false;

      if (auth && typeof onAuthStateChangedFn === 'function' && !_authListenerBound) {
        _authListenerBound = true;
        onAuthStateChangedFn(auth, handleAuthUserChanged, (authErr) => {
          console.warn('Auth state listener warning:', authErr);
          handleAuthUserChanged(null);
        });
      }

      // Lazy-load upload helper in background (non-blocking for Browse)
      import('./src/js/media-upload.js')
        .then((m) => { uploadAnyMediaFn = m.uploadAnyMedia; })
        .catch(() => {});

      return true;
    } catch (err) {
      _firebaseInitFailed = true;
      console.warn('Firebase initialization failed:', err);
      return false;
    } finally {
      _firebaseInitPromise = null;
    }
  })();

  return _firebaseInitPromise;
}

function applyGuestUserState() {
  currentUser = null;
  userUID = null;
  userEmail = null;
  userUsername = null;
  userTokens = 0;

  const nexUserEl = document.getElementById('nexUsername');
  const userEmailEl = document.getElementById('userEmail');
  const userUIDEl = document.getElementById('userUID');
  const sellerDisplay = document.getElementById('sellerUsernameDisplay');
  if (nexUserEl) nexUserEl.value = '';
  if (userEmailEl) userEmailEl.value = '';
  if (userUIDEl) userUIDEl.value = '';
  if (sellerDisplay) sellerDisplay.textContent = 'Guest (Sign in to post ads)';
  updateTokenDisplay();
}

async function handleAuthUserChanged(user) {
  if (user) {
    currentUser = user;
    userUID = user.uid;
    userEmail = user.email || 'No email';

    try {
      const userRef = docFn(db, 'users', userUID);
      const userSnap = await withTimeout(getDocFn(userRef), 4500, 'User profile');
      if (userSnap.exists()) {
        const userData = userSnap.data();
        userUsername = userData.username || userData.name || user.displayName || 'NEX User';
        userTokens = Number(userData.tokens || 0);
      } else {
        userUsername = user.displayName || 'NEX User';
        userTokens = 0;
      }
    } catch (error) {
      console.warn('Error fetching user document:', error);
      userUsername = user.displayName || 'NEX User';
      userTokens = 0;
    }

    const nexUserEl = document.getElementById('nexUsername');
    const userEmailEl = document.getElementById('userEmail');
    const userUIDEl = document.getElementById('userUID');
    const sellerDisplay = document.getElementById('sellerUsernameDisplay');
    if (nexUserEl) nexUserEl.value = userUsername;
    if (userEmailEl) userEmailEl.value = userEmail;
    if (userUIDEl) userUIDEl.value = userUID;
    if (sellerDisplay) sellerDisplay.textContent = `${userUsername} (${userEmail})`;

    updateTokenDisplay();
    loadCartFromLocalStorage();
    if (!_initialLoadStarted) {
      loadAllAds();
    }
    checkExpiredAds();
    if (!_expiryIntervalId) {
      _expiryIntervalId = setInterval(checkExpiredAds, 600000);
    }
  } else {
    // Allow guest / embedded / test_auth browsing without redirecting to index.html
    applyGuestUserState();
    loadCartFromLocalStorage();
    if (!_initialLoadStarted) {
      loadAllAds();
    }
  }
}

async function bootMarketplace() {
  loadCartFromLocalStorage();
  const ok = await initFirebaseBackend(false);
  if (!ok) {
    applyGuestUserState();
    renderAdsErrorFallback('Unable to connect to Marketplace services. Please check your network and retry.');
    notifyParentRouteReady();
    return;
  }
  if (!_initialLoadStarted) {
    await loadAllAds();
  }
  notifyParentRouteReady();
}

window.addEventListener('error', (event) => {
  console.warn('[Market Error Boundary]', event?.message || event?.error);
  const container = document.getElementById('adsList');
  if (container && container.textContent?.includes('Loading Marketplace')) {
    renderAdsErrorFallback('An unexpected error occurred while loading Marketplace.');
  }
  notifyParentRouteReady();
});

window.addEventListener('unhandledrejection', (event) => {
  console.warn('[Market Rejection Boundary]', event?.reason?.message || event?.reason);
  const container = document.getElementById('adsList');
  if (container && container.textContent?.includes('Loading Marketplace')) {
    renderAdsErrorFallback('A network or data error occurred while loading Marketplace.');
  }
  notifyParentRouteReady();
});

// Initialize cart from localStorage immediately during script init or DOMContentLoaded
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', loadCartFromLocalStorage);
} else {
  loadCartFromLocalStorage();
}

// ============================================================
// DOM EVENT LISTENERS
// ============================================================
let _marketDomInitialized = false;
function initMarketDOM() {
  if (_marketDomInitialized) return;
  _marketDomInitialized = true;
  // Ensure active Light / Dark / 20-palette theme classes are synced on DOM ready
  syncMarketTheme();

  // Load cached cart for guest/unauthenticated users without waiting for Firebase Auth
  loadCartFromLocalStorage();

  // Initialize Regional Geo-CDN & Privacy Partition
  try {
    marketGeoCdn.renderRegionSelectorBar('geoRegionSelectorMount');
    marketGeoCdn.onRegionChange(() => {
      renderFilteredAds();
      updateFormCurrency();
    });
    document.getElementById('adCountry')?.addEventListener('change', updateFormCurrency);
    updateFormCurrency();
  } catch (err) {
    console.warn('[GeoCDN] Init warning:', err);
  }

  // Navigation Buttons
  document.getElementById('backBtn')?.addEventListener('click', navigateBackToChat);
  const logoBtn = document.getElementById('headerLogoImg');
  if (logoBtn) {
    logoBtn.addEventListener('click', navigateBackToChat);
    logoBtn.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        navigateBackToChat();
      }
    });
  }
  document.getElementById('bottomNavChats')?.addEventListener('click', navigateBackToChat);

  // Offline / Online Banner Sync
  const syncOfflineBanner = () => {
    const el = document.getElementById('offlineIndicator');
    if (el) el.style.display = navigator.onLine === false ? 'flex' : 'none';
  };
  syncOfflineBanner();
  window.addEventListener('online', syncOfflineBanner);
  window.addEventListener('offline', syncOfflineBanner);

  // Start marketplace boot & notify parent shell
  bootMarketplace();
  notifyParentRouteReady();

  // Top tabs listeners (Desktop)
  document.querySelectorAll('.top-nav-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const view = tab.getAttribute('data-view');
      if (view) showView(view);
    });
  });

  // Bottom navigation listeners (Mobile)
  document.querySelectorAll('.bottom-nav .nav-item[data-view]').forEach(item => {
    item.addEventListener('click', () => {
      const view = item.getAttribute('data-view');
      if (view) showView(view);
    });
  });

  // Cart Header Button
  document.getElementById('cartHeaderBtn')?.addEventListener('click', () => showView('cart'));
  document.getElementById('continueShopping')?.addEventListener('click', () => showView('browse'));
  document.getElementById('backFromDetailBtn')?.addEventListener('click', () => showView('browse'));

  // Create New Ad Button (inside My Ads)
  document.getElementById('createNewAdBtn')?.addEventListener('click', () => {
    showView('upload');
    resetAdForm();
  });

  // Grid / List View Toggle
  document.getElementById('gridViewBtn')?.addEventListener('click', () => {
    document.getElementById('adsList')?.classList.remove('list-view');
    document.getElementById('gridViewBtn')?.classList.add('active');
    document.getElementById('listViewBtn')?.classList.remove('active');
  });

  document.getElementById('listViewBtn')?.addEventListener('click', () => {
    document.getElementById('adsList')?.classList.add('list-view');
    document.getElementById('listViewBtn')?.classList.add('active');
    document.getElementById('gridViewBtn')?.classList.remove('active');
  });

  // Category filter chips
  document.querySelectorAll('#categoryChips .chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#categoryChips .chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      selectedCategory = chip.getAttribute('data-category') || '';
      renderFilteredAds();
    });
  });

  // Live Search Input
  const searchInput = document.getElementById('searchAds');
  const clearBtn = document.getElementById('clearSearchBtn');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchTerm = e.target.value.toLowerCase().trim();
      if (clearBtn) clearBtn.style.display = searchTerm ? 'block' : 'none';
      renderFilteredAds();
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      searchTerm = '';
      clearBtn.style.display = 'none';
      renderFilteredAds();
      searchInput?.focus();
    });
  }

  // Duration Plan Radios
  document.querySelectorAll('input[name="durationPlan"]').forEach(radio => {
    radio.addEventListener('change', updateTokenDisplay);
  });

  // Image Upload Area Handlers
  const uploadArea = document.getElementById('imageUploadArea');
  const fileInput = document.getElementById('productImage');
  const previewContainer = document.getElementById('imagePreview');
  const previewImg = document.getElementById('previewImg');
  const removeBtn = document.getElementById('removeImageBtn');

  if (uploadArea && fileInput) {
    uploadArea.addEventListener('click', () => fileInput.click());
    
    // Drag & Drop
    uploadArea.addEventListener('dragover', (e) => {
      e.preventDefault();
      uploadArea.style.borderColor = 'var(--nex-theme-accent, var(--accent-primary))';
      uploadArea.style.background = 'var(--nex-theme-active, rgba(0, 240, 118, 0.2))';
    });

    uploadArea.addEventListener('dragleave', () => {
      uploadArea.style.borderColor = '';
      uploadArea.style.background = '';
    });

    uploadArea.addEventListener('drop', (e) => {
      e.preventDefault();
      uploadArea.style.borderColor = '';
      uploadArea.style.background = '';
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        fileInput.files = e.dataTransfer.files;
        handleFileSelection(fileInput.files[0]);
      }
    });

    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleFileSelection(e.target.files[0]);
      }
    });
  }

  function handleFileSelection(file) {
    if (!file) return;
    const isVideo = isVideoCandidate(file);
    if (!isVideo && file.size > 50 * 1024 * 1024) {
      showNotification('File size exceeds 50MB limit.', 'error');
      if (fileInput) fileInput.value = '';
      return;
    }

    const objectUrl = URL.createObjectURL(file);

    if (previewContainer) {
      if (isVideo) {
        previewContainer.innerHTML = `
          <video src="${objectUrl}" style="width:100%; max-height:240px; object-fit:cover;" controls autoplay muted playsinline></video>
          <button type="button" class="remove-image-btn" id="removeImageBtn" title="Remove Media" aria-label="Remove Media"><i class="fa-solid fa-xmark"></i></button>
        `;
      } else {
        previewContainer.innerHTML = `
          <img src="${objectUrl}" style="width:100%; max-height:240px; object-fit:cover;" alt="Preview">
          <button type="button" class="remove-image-btn" id="removeImageBtn" title="Remove Media" aria-label="Remove Media"><i class="fa-solid fa-xmark"></i></button>
        `;
      }

      previewContainer.style.display = 'block';
      if (uploadArea) uploadArea.style.display = 'none';

      // Re-attach remove listener
      document.getElementById('removeImageBtn')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        resetImageUpload();
      });
    }

    if (isVideo) {
      validateVideoDuration(file, { maxSeconds: 180, label: 'Advertisement video' })
        .then((check) => {
          if (fileInput?.files?.[0] !== file) return;
          if (!check.ok) {
            resetImageUpload();
            showNotification(check.reason, 'error');
          }
        })
        .catch(() => {});
    }
  }

  if (removeBtn) {
    removeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      resetImageUpload();
    });
  }

  function resetImageUpload() {
    if (fileInput) fileInput.value = '';
    if (previewContainer) {
      previewContainer.style.display = 'none';
      previewContainer.innerHTML = `
        <img id="previewImg" src="" alt="Preview">
        <button type="button" class="remove-image-btn" id="removeImageBtn" title="Remove Media" aria-label="Remove Media"><i class="fa-solid fa-xmark"></i></button>
      `;
    }
    if (uploadArea) uploadArea.style.display = 'block';
  }

  // Checkout Button (Routes to Chat Checkout)
  document.getElementById('checkoutBtn')?.addEventListener('click', () => {
    if (cartItems.length > 0) {
      const item = cartItems[0];
      const count = cartItems.length;
      const total = cartItems.reduce((s, i) => s + (i.productPrice * i.quantity), 0);
      const summaryMsg = `Hi ${item.sellerUsername}, I want to purchase ${count > 1 ? `${count} items (total $${total.toFixed(2)})` : `"${item.productName}" for $${item.productPrice.toFixed(2)}`} from NEXCHAT Marketplace!`;

      sessionStorage.setItem('targetUserUID', item.sellerUID);
      sessionStorage.setItem('targetUsername', item.sellerUsername);
      sessionStorage.setItem('productName', item.productName);
      sessionStorage.setItem('fromAdvertisement', 'true');

      showNotification('Opening chat with seller...', 'success');
      openSellerChat(item.sellerUID, item.sellerUsername, item.productName);
    }
  });

  // Post Ad Form Submit
  document.getElementById('adForm')?.addEventListener('submit', handleAdSubmit);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMarketDOM, { once: true });
} else {
  initMarketDOM();
}

// ============================================================
// VIEW SWITCHING
// ============================================================

function updateFormCurrency() {
  const adCountryEl = document.getElementById('adCountry');
  const selectedCode = adCountryEl ? adCountryEl.value : marketGeoCdn.getActiveCountry();
  const info = SUPPORTED_COUNTRIES[selectedCode] || marketGeoCdn.getActiveCountryInfo();
  const labelEl = document.getElementById('adPriceCurrencyLabel');
  const prefixEl = document.getElementById('adPricePrefix');
  if (labelEl) labelEl.textContent = `${info.currency} ${info.symbol}`;
  if (prefixEl) prefixEl.textContent = info.symbol;
}

function showView(view) {
  currentView = view;
  const sections = {
    'browse': 'adsListSection',
    'upload': 'uploadSection',
    'myads': 'myAdsSection',
    'cart': 'cartSection',
    'detail': 'adDetailSection'
  };

  Object.keys(sections).forEach(v => {
    const el = document.getElementById(sections[v]);
    if (el) el.style.display = (v === view) ? 'block' : 'none';
  });

  // Update desktop tabs
  document.querySelectorAll('.top-nav-tab').forEach(t => {
    t.classList.toggle('active', t.getAttribute('data-view') === view);
  });

  // Update mobile bottom nav
  document.querySelectorAll('.bottom-nav .nav-item[data-view]').forEach(item => {
    item.classList.toggle('active', item.getAttribute('data-view') === view);
  });

  if (view === 'browse') {
    renderFilteredAds();
  } else if (view === 'upload') {
    updateTokenDisplay();
  } else if (view === 'myads') {
    loadUserAds();
  } else if (view === 'cart') {
    displayCart();
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.showMarketView = showView;

// ============================================================
// TOKEN BALANCE CALCULATION & DISPLAY
// ============================================================
function updateTokenDisplay() {
  const tokenHeaderEl = document.getElementById('headerTokenCount');
  if (tokenHeaderEl) {
    tokenHeaderEl.textContent = formatBalanceDisplay(userTokens);
  }

  const selectedRadio = document.querySelector('input[name="durationPlan"]:checked');
  if (!selectedRadio) return;
  const plan = DURATION_PLANS[selectedRadio.value] || DURATION_PLANS['48'];
  const warningEl = document.getElementById('tokenWarning');
  if (!warningEl) return;

  if (!currentUser || !userUID) {
    warningEl.innerHTML = `<i class="fa-solid fa-circle-info"></i> Sign in required to publish advertisements (${plan.tokens} Tokens per ${plan.hours}h listing).`;
    warningEl.className = 'token-warning error';
    warningEl.style.display = 'block';
    return;
  }

  if (userTokens < plan.tokens) {
    warningEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Insufficient tokens! You need ${plan.tokens} tokens, but currently have ${formatBalanceDisplay(userTokens)}. <a href="cart.html" style="color: var(--nex-theme-accent, #00f076); font-weight: 700; text-decoration: underline; margin-left: 6px;">Get Tokens</a>`;
    warningEl.className = 'token-warning error';
    warningEl.style.display = 'block';
  } else {
    warningEl.innerHTML = `<i class="fa-solid fa-circle-check"></i> Balance verified: ${formatBalanceDisplay(userTokens)} Tokens available (${plan.tokens} Tokens will be deducted upon posting).`;
    warningEl.className = 'token-warning success';
    warningEl.style.display = 'block';
  }
}

function renderAdsErrorFallback(message) {
  const container = document.getElementById('adsList');
  if (!container) return;
  const safeMsg = escapeHtml(message || 'Please verify your network connection and try again.');
  container.innerHTML = `
    <div class="empty-state market-error-fallback">
      <div class="empty-icon" style="color: var(--danger-color);"><i class="fa-solid fa-circle-exclamation"></i></div>
      <p class="empty-title">Unable to Load Marketplace</p>
      <p class="empty-sub">${safeMsg}</p>
      <button type="button" class="btn-primary mt-12" id="adsRetryBtn" style="max-width: 200px; margin: 12px auto 0;">
        <i class="fa-solid fa-rotate-right"></i> Retry
      </button>
    </div>
  `;
  document.getElementById('adsRetryBtn')?.addEventListener('click', () => {
    retryMarketLoad();
  });
}

async function retryMarketLoad() {
  const container = document.getElementById('adsList');
  if (container) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i class="fa-solid fa-spinner fa-spin"></i></div>
        <p class="empty-title">Reconnecting to Marketplace...</p>
        <p class="empty-sub">Fetching verified products from NEXCHAT users</p>
      </div>
    `;
  }
  const ok = await initFirebaseBackend(true);
  if (!ok) {
    renderAdsErrorFallback('Marketplace services are still unreachable. Please check your connection and try again.');
    notifyParentRouteReady();
    return;
  }
  await loadAllAds(true);
}

// ============================================================
// LOAD ALL ADVERTISEMENTS (EXPLORE FEED)
// ============================================================
async function loadAllAds(forceReload = false) {
  if (_adsLoadPromise && !forceReload) {
    return _adsLoadPromise;
  }
  _initialLoadStarted = true;

  _adsLoadPromise = (async () => {
    try {
      const ok = await initFirebaseBackend(false);
      if (!ok || !db || !getDocsFn || !queryFn || !collectionFn || !whereFn) {
        renderAdsErrorFallback('Marketplace backend unavailable. Please check your connection and retry.');
        notifyParentRouteReady();
        return;
      }

      const fetchTimeoutMs = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 3000 : 10000;
      const snap = await withTimeout(
        getDocsFn(queryFn(collectionFn(db, 'advertisements'), whereFn('status', '==', 'active'))),
        fetchTimeoutMs,
        'Marketplace ads fetch'
      );

      allAds = [];
      const nowMs = Date.now();

      snap.forEach(d => {
        const data = d.data();
        const exp = parseAdExpiry(data.expiresAt);
        // Never drop valid ads when expiresAt is missing or unparseable
        if (!exp || exp.getTime() > nowMs) {
          allAds.push({ id: d.id, ...data });
        }
      });

      allAds.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      renderFilteredAds();
      notifyParentRouteReady();
    } catch (err) {
      console.warn('Failed to load advertisements:', err);
      renderAdsErrorFallback(err?.message || 'Please verify your network connection and try again.');
      notifyParentRouteReady();
    } finally {
      _adsLoadPromise = null;
    }
  })();

  return _adsLoadPromise;
}

// ============================================================
// FILTER AND RENDER ADS
// ============================================================
function renderFilteredAds() {
  let filtered = allAds.filter(ad => marketGeoCdn.isAdVisible(ad));

  if (selectedCategory) {
    filtered = filtered.filter(ad => (ad.productCategory || '').toLowerCase() === selectedCategory.toLowerCase());
  }

  if (searchTerm) {
    filtered = filtered.filter(ad =>
      (ad.productName || '').toLowerCase().includes(searchTerm) ||
      (ad.productDescription || '').toLowerCase().includes(searchTerm) ||
      (ad.sellerUsername || '').toLowerCase().includes(searchTerm)
    );
  }

  displayAds(filtered);
}

function displayAds(ads) {
  const container = document.getElementById('adsList');
  if (!container) return;

  if (ads.length === 0) {
    const isCatalogEmpty = allAds.length === 0 && !searchTerm && !selectedCategory;
    const emptyTitle = isCatalogEmpty
      ? 'No Marketplace Listings Yet'
      : (searchTerm ? 'No Matching Products' : 'No Listings in this Category');
    const emptySub = isCatalogEmpty
      ? 'Be the first seller to post an item on NEXCHAT Marketplace!'
      : (searchTerm ? 'Try a different search keyword.' : 'No listings match the current region or category filter.');

    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i class="fa-solid fa-box-open"></i></div>
        <p class="empty-title">${emptyTitle}</p>
        <p class="empty-sub">${emptySub}</p>
        <button type="button" class="btn-primary mt-12" style="max-width: 220px; margin: 12px auto 0;" onclick="window.showMarketView('upload')">
          <i class="fa-solid fa-plus"></i> Post an Ad
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = ads.map(ad => {
    const hours = getRemainingHours(ad.expiresAt);
    const expiryBadgeText = hours === null ? 'Active' : `${hours}h`;
    const expiryListText = hours === null ? 'Active' : `${hours}h left`;
    let rawImg = (ad.imageURL && typeof ad.imageURL === 'string' && ad.imageURL.trim()) ? ad.imageURL.trim() : 'logo.jpg';
    const isRealVideo = typeof rawImg === 'string' && /\.(mp4|webm|mov|ogg)(\?.*)?$/i.test(rawImg);
    const catInfo = CATEGORY_MAP[ad.productCategory] || { emoji: '', label: ad.productCategory || 'Other', icon: 'fa-box' };
    const countryCode = (ad.country || 'CA').toUpperCase();
    const isGlobal = ad.shippingScope === 'global' || countryCode === 'GLOBAL';
    const formattedPrice = marketGeoCdn.formatPrice(ad.productPrice, ad.country);

    const mediaHtml = isRealVideo
      ? `<video src="${escapeHtml(rawImg)}" class="ad-card-image" autoplay muted loop playsinline></video>`
      : `<img src="${escapeHtml(rawImg)}" class="ad-card-image" alt="${escapeHtml(ad.productName)}" loading="lazy" onerror="this.onerror=null;this.src='logo.jpg';">`;

    return `
      <div class="ad-card" onclick="window.viewAdDetail('${ad.id}')">
        <div class="ad-card-media-wrap">
          ${mediaHtml}
          <div class="ad-card-badges-overlay">
            <span class="ad-card-category-badge"><i class="fa-solid ${catInfo.icon || 'fa-box'}"></i> ${escapeHtml(catInfo.label)}</span>
            <span class="ad-card-expiry-badge"><i class="fa-regular fa-clock"></i> ${expiryBadgeText}</span>
            <div class="ad-card-geo-badge">
              <span class="country-pill-tag"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(countryCode)}</span>
              ${isGlobal ? '<span class="shipping-pill-tag"><i class="fa-solid fa-plane"></i> Global</span>' : ''}
            </div>
          </div>
        </div>
        <div class="ad-card-content">
          <div class="ad-card-list-meta">
            <span class="ad-list-cat-pill"><i class="fa-solid ${catInfo.icon || 'fa-box'}"></i> ${escapeHtml(catInfo.label)}</span>
            <span class="ad-list-country-pill"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(countryCode)}</span>
            <span class="ad-list-time-pill"><i class="fa-regular fa-clock"></i> ${expiryListText}</span>
          </div>
          <div class="ad-card-title" title="${escapeHtml(ad.productName)}">${escapeHtml(ad.productName)}</div>
          <div class="ad-card-price-row">
            <div class="ad-card-price">${escapeHtml(formattedPrice)}</div>
            <div class="ad-card-seller" title="Seller: ${escapeHtml(ad.sellerUsername || 'Seller')}">
              <i class="fa-solid fa-user-check"></i> <span>${escapeHtml(ad.sellerUsername || 'Seller')}</span>
            </div>
          </div>
          <div class="ad-card-actions">
            <button type="button" class="card-action-btn chat-btn" onclick="window.contactSeller(event, '${ad.id}')">
              <i class="fa-solid fa-comment-dots"></i> Chat
            </button>
            <button type="button" class="card-action-btn cart-btn" onclick="window.addToCartFromCard(event, '${ad.id}')">
              <i class="fa-solid fa-cart-plus"></i> Cart
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// ============================================================
// MY ADVERTISEMENTS
// ============================================================
async function loadUserAds() {
  const container = document.getElementById('myAdsList');
  if (!container) return;

  if (!userUID) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i class="fa-solid fa-user-lock"></i></div>
        <p class="empty-title">Sign in to Manage Listings</p>
        <p class="empty-sub">Sign in to your NEXCHAT account to create, track, and manage your marketplace advertisements.</p>
        <button type="button" class="btn-secondary mt-12" style="max-width: 220px; margin: 12px auto 0;" onclick="window.showMarketView('browse')">
          <i class="fa-solid fa-shop"></i> Browse Marketplace
        </button>
      </div>
    `;
    return;
  }

  try {
    const ok = await initFirebaseBackend(false);
    if (!ok || !db || !getDocsFn || !queryFn || !collectionFn || !whereFn) {
      throw new Error('Marketplace backend unavailable.');
    }
    const snap = await withTimeout(
      getDocsFn(queryFn(collectionFn(db, 'advertisements'), whereFn('sellerUID', '==', userUID))),
      6500,
      'User ads fetch'
    );
    const userAds = [];
    snap.forEach(d => userAds.push({ id: d.id, ...d.data() }));
    userAds.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

    if (userAds.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon"><i class="fa-solid fa-box-open"></i></div>
          <p class="empty-title">No Active Listings</p>
          <p class="empty-sub">You have not posted any advertisements yet.</p>
          <button type="button" class="btn-primary mt-12" style="max-width: 220px; margin: 12px auto 0;" onclick="window.showMarketView('upload')">
            <i class="fa-solid fa-plus"></i> Post Your First Ad
          </button>
        </div>
      `;
      return;
    }

    container.innerHTML = userAds.map(ad => {
      const exp = parseAdExpiry(ad.expiresAt);
      const expired = Boolean(exp && exp.getTime() <= Date.now());
      const hours = getRemainingHours(ad.expiresAt);
      const expiryLabel = hours === null ? 'Active' : `${hours}h`;
      const imageUrl = ad.imageURL || 'logo.jpg';
      const isVideo = typeof imageUrl === 'string' && /\.(mp4|webm|mov|ogg)(\?.*)?$/i.test(imageUrl);
      const catInfo = CATEGORY_MAP[ad.productCategory] || { emoji: '', label: ad.productCategory || 'Other' };

      const mediaHtml = isVideo
        ? `<video src="${escapeHtml(imageUrl)}" class="ad-card-image" autoplay muted loop playsinline></video>`
        : `<img src="${escapeHtml(imageUrl)}" class="ad-card-image" alt="${escapeHtml(ad.productName)}" loading="lazy" onerror="this.onerror=null;this.src='logo.jpg';">`;

      return `
        <div class="ad-card ${expired ? 'expired' : ''}">
          <div class="ad-card-media-wrap" onclick="window.viewAdDetail('${ad.id}')">
            ${mediaHtml}
            <div class="ad-card-category-badge"><i class="fa-solid ${catInfo.icon || 'fa-box'}"></i> ${escapeHtml(catInfo.label)}</div>
            <div class="ad-card-expiry-badge">
              ${expired ? '<i class="fa-solid fa-ban"></i> EXPIRED' : `<i class="fa-regular fa-clock"></i> ${expiryLabel}`}
            </div>
          </div>
          <div class="ad-card-content">
            <div class="ad-card-title">${escapeHtml(ad.productName)}</div>
            <div class="ad-card-price-row">
              <div class="ad-card-price">$${parseFloat(ad.productPrice || 0).toFixed(2)}</div>
            </div>
            <div class="ad-card-actions">
              <button type="button" class="card-action-btn" onclick="window.viewAdDetail('${ad.id}')">
                <i class="fa-solid fa-eye"></i> View
              </button>
              <button type="button" class="card-action-btn delete-btn" onclick="window.deleteAd(event, '${ad.id}')">
                <i class="fa-solid fa-trash-can"></i> Delete Listing
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.warn('Error loading user ads:', err);
    container.innerHTML = `
      <div class="empty-state market-error-fallback">
        <div class="empty-icon" style="color: var(--danger-color);"><i class="fa-solid fa-circle-exclamation"></i></div>
        <p class="empty-title">Unable to Load Your Listings</p>
        <p class="empty-sub">${escapeHtml(err?.message || 'Please check your connection and try again.')}</p>
        <button type="button" class="btn-secondary mt-12" style="max-width: 200px; margin: 12px auto 0;" onclick="window.showMarketView('myads')">
          <i class="fa-solid fa-rotate-right"></i> Retry
        </button>
      </div>
    `;
  }
}

// ============================================================
// AD DETAIL VIEW
// ============================================================
function viewAdDetail(adId) {
  currentDetailAd = allAds.find(a => a.id === adId);
  if (!currentDetailAd) return;

  const detailImgContainer = document.getElementById('detailImageContainer');
  if (detailImgContainer) {
    const isVideo = currentDetailAd.mediaType === 'video' || (currentDetailAd.imageURL && currentDetailAd.imageURL.includes('.mp4'));
    const catInfo = CATEGORY_MAP[currentDetailAd.productCategory] || { emoji: '', label: currentDetailAd.productCategory || 'Other' };
    
    if (isVideo) {
      detailImgContainer.innerHTML = `
        <video src="${currentDetailAd.imageURL}" style="width:100%; max-height:380px; object-fit:cover;" controls autoplay playsinline></video>
        <div class="detail-category-badge"><i class="fa-solid ${catInfo.icon || 'fa-box'}"></i> ${catInfo.label}</div>
      `;
    } else {
      detailImgContainer.innerHTML = `
        <img src="${currentDetailAd.imageURL || 'logo.jpg'}" id="detailImage" alt="${escapeHtml(currentDetailAd.productName)}" onerror="this.onerror=null;this.src='logo.jpg';">
        <div class="detail-category-badge"><i class="fa-solid ${catInfo.icon || 'fa-box'}"></i> ${catInfo.label}</div>
      `;
    }
  }

  const hours = getRemainingHours(currentDetailAd.expiresAt);

  const nameEl = document.getElementById('detailName');
  const priceEl = document.getElementById('detailPrice');
  const descEl = document.getElementById('detailDescription');
  const catEl = document.getElementById('detailCategory');
  const expEl = document.getElementById('detailExpiry');
  const userEl = document.getElementById('detailUsername');
  const uidEl = document.getElementById('detailUID');

  if (nameEl) nameEl.textContent = currentDetailAd.productName;
  if (priceEl) priceEl.textContent = `$${parseFloat(currentDetailAd.productPrice || 0).toFixed(2)}`;
  if (descEl) descEl.textContent = currentDetailAd.productDescription || 'No description provided.';
  if (catEl) catEl.textContent = currentDetailAd.productCategory || 'General';
  if (expEl) expEl.textContent = hours === null ? 'Active' : `${hours} hours remaining`;
  if (userEl) userEl.textContent = currentDetailAd.sellerUsername || 'Verified Seller';
  if (uidEl) uidEl.textContent = `UID: ${currentDetailAd.sellerUID || 'N/A'}`;

  // Hook up detail action buttons
  const chatBtn = document.getElementById('contactSellerBtn');
  if (chatBtn) {
    chatBtn.onclick = () => contactSeller(null, currentDetailAd.id);
  }

  const cartBtn = document.getElementById('addToCartDetailBtn');
  if (cartBtn) {
    cartBtn.onclick = (e) => addToCartFromCard(e, currentDetailAd.id);
  }

  showView('detail');
}

// ============================================================
// CONTACT SELLER (DIRECT CHAT INTEGRATION)
// ============================================================
function contactSeller(e, id) {
  if (e) e.stopPropagation();
  const ad = id ? (allAds.find(a => a.id === id) || currentDetailAd) : currentDetailAd;
  if (!ad) return;

  if (ad.sellerUID && ad.sellerUID === userUID) {
    showNotification('This is your own advertisement listing.', 'info');
    return;
  }

  showNotification(`Connecting with ${ad.sellerUsername || 'Seller'}...`, 'success');
  openSellerChat(ad.sellerUID, ad.sellerUsername, ad.productName);
}

const MAX_INLINE_DATAURL_CHARS = 450000;

function readFileAsDataUrlBounded(file, maxChars = MAX_INLINE_DATAURL_CHARS) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read media file for fallback.'));
    reader.onload = (ev) => {
      const result = ev?.target?.result;
      if (typeof result !== 'string' || result.length > maxChars) {
        reject(new Error('Media exceeds safe Firestore inline limit. Please retry with a smaller file.'));
        return;
      }
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
}

async function compressImageToBoundedDataUrl(file, maxChars = MAX_INLINE_DATAURL_CHARS) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image could not be decoded for compression.'));
      el.src = objectUrl;
    });

    const maxDims = [960, 720, 480];
    const qualities = [0.76, 0.6, 0.45];

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, w, h);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', q);
        if (dataUrl && dataUrl.length <= maxChars) {
          return dataUrl;
        }
      }
    }
    throw new Error('Cloud upload failed and compressed image still exceeds safe Firestore limit.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function encodeBoundedDataUrlFallback(file) {
  if (!file) throw new Error('No file provided.');
  if (isVideoCandidate(file)) {
    throw new Error('All cloud video vaults failed or are currently unreachable. Please check your connection/storage configuration and retry.');
  }
  if (file.type && file.type.startsWith('image/')) {
    if (file.size <= 250 * 1024) {
      try {
        return await readFileAsDataUrlBounded(file, MAX_INLINE_DATAURL_CHARS);
      } catch (_) {}
    }
    return compressImageToBoundedDataUrl(file, MAX_INLINE_DATAURL_CHARS);
  }
  if (file.size > 300 * 1024) {
    throw new Error('All cloud media vaults failed or are currently unreachable. Please check your connection and retry.');
  }
  return readFileAsDataUrlBounded(file, MAX_INLINE_DATAURL_CHARS);
}

// ============================================================
// POST ADVERTISEMENT FORM HANDLER
// ============================================================
async function handleAdSubmit(e) {
  e.preventDefault();

  if (!currentUser || !userUID) {
    showNotification('Please sign in to publish an advertisement.', 'error');
    showStatus('Sign in required before publishing.', 'error');
    return;
  }

  const ok = await initFirebaseBackend(false);
  if (!ok || !db || !addDocFn || !collectionFn) {
    showNotification('Marketplace backend unavailable. Please check your connection and retry.', 'error');
    return;
  }

  const fileInput = document.getElementById('productImage');
  const imageFile = fileInput?.files?.[0];
  const productName = document.getElementById('productName')?.value.trim();
  const productPrice = parseFloat(document.getElementById('productPrice')?.value);
  const productCategory = document.getElementById('productCategory')?.value;
  const productDescription = document.getElementById('productDescription')?.value.trim();
  const selectedRadio = document.querySelector('input[name="durationPlan"]:checked');
  const plan = DURATION_PLANS[selectedRadio?.value] || DURATION_PLANS['48'];

  if (!imageFile) {
    showNotification('Please select a product image or video.', 'error');
    return;
  }

  const isVideoAd = isVideoCandidate(imageFile);
  if (isVideoAd) {
    const durCheck = await validateVideoDuration(imageFile, { maxSeconds: 180, label: 'Advertisement video' });
    if (!durCheck.ok) {
      showNotification(durCheck.reason, 'error');
      return;
    }
  }

  if (!productName || productName.length < 3) {
    showNotification('Product title must be at least 3 characters.', 'error');
    return;
  }

  // [FORTRESS AI Cloud Defender: Marketplace Ad Listing Guard]
  if (window.fortressGuard) {
    const nameCheck = window.fortressGuard(productName, 'Marketplace Product Title');
    if (!nameCheck.safe) {
      showNotification('Product title contains prohibited content.', 'error');
      return;
    }
    if (productDescription) {
      const descCheck = window.fortressGuard(productDescription, 'Marketplace Product Description');
      if (!descCheck.safe) {
        showNotification('Product description contains prohibited content.', 'error');
        return;
      }
    }
  }

  if (isNaN(productPrice) || productPrice < 0) {
    showNotification('Please enter a valid price.', 'error');
    return;
  }

  if (!productCategory) {
    showNotification('Please select a category.', 'error');
    return;
  }

  if (userTokens < plan.tokens) {
    showNotification(`Insufficient tokens! You need ${plan.tokens} tokens but currently have ${userTokens}.`, 'error');
    return;
  }

  const submitBtn = document.getElementById('postAdBtn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading Media...';
  }

  showStatus('Uploading media to NEX-VAULT...', 'loading');

  try {
    let url = '';
    try {
      if (!uploadAnyMediaFn) {
        const mediaMod = await import('./src/js/media-upload.js');
        uploadAnyMediaFn = mediaMod.uploadAnyMedia;
      }
      const uploadRes = await uploadAnyMediaFn(imageFile, {
        folder: `advertisements/${userUID}`,
        uid: userUID,
        onProgress: (percent) => {
          showStatus(`Uploading media: ${percent}%...`, 'loading');
        }
      });
      url = uploadRes.url || uploadRes.downloadUrl;
    } catch (upErr) {
      if (isVideoAd) {
        throw new Error('All cloud video vaults failed or are currently unreachable. Please check your connection/storage configuration and retry.');
      }
      console.warn('Cloud Storage API upload failed, encoding bounded DataURL fallback:', upErr);
      url = await encodeBoundedDataUrlFallback(imageFile);
    }

    const expiresAt = new Date(Date.now() + plan.hours * 60 * 60 * 1000);

    const adCountry = document.getElementById('adCountry')?.value || marketGeoCdn.getActiveCountry() || 'CA';
    const adShippingScope = document.getElementById('adShippingScope')?.value || 'local';
    const countryInfo = SUPPORTED_COUNTRIES[adCountry] || marketGeoCdn.getActiveCountryInfo();

    const adData = {
      title: productName,
      productName: productName,
      description: productDescription,
      productDescription: productDescription,
      productPrice: productPrice,
      productCategory: productCategory,
      country: adCountry,
      shippingScope: adShippingScope,
      currency: countryInfo.currency || 'USD',
      currencySymbol: countryInfo.symbol || '$',
      imageURL: url,
      mediaType: isVideoAd ? 'video' : 'image',
      sellerUID: userUID,
      sellerUsername: userUsername,
      sellerEmail: userEmail,
      createdAt: serverTimestampFn(),
      updatedAt: serverTimestampFn(),
      expiresAt: expiresAt,
      durationHours: plan.hours,
      durationTokens: plan.tokens,
      status: 'active',
      views: 0
    };

    await addDocFn(collectionFn(db, 'advertisements'), adData);
    await deductUserTokens(plan.tokens);

    showStatus('Advertisement published successfully!', 'success');
    showNotification('Your advertisement is now live on NEXCHAT Marketplace!', 'success');

    resetAdForm();
    await loadAllAds(true);

    setTimeout(() => {
      showView('browse');
    }, 1200);
  } catch (err) {
    console.error('Publish ad failed:', err);
    showStatus('Failed to publish advertisement: ' + err.message, 'error');
    showNotification('Error: ' + err.message, 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-rocket"></i> Publish Advertisement';
    }
  }
}

async function deductUserTokens(amount) {
  try {
    if (!db || !updateDocFn || !docFn || !userUID) return;
    userTokens = Math.max(0, userTokens - amount);
    await updateDocFn(docFn(db, 'users', userUID), { tokens: userTokens });
    updateTokenDisplay();
  } catch (err) {
    console.warn('Token deduction failed:', err);
  }
}

function resetAdForm() {
  document.getElementById('adForm')?.reset();
  const fileInput = document.getElementById('productImage');
  if (fileInput) fileInput.value = '';
  const previewContainer = document.getElementById('imagePreview');
  if (previewContainer) previewContainer.style.display = 'none';
  const uploadArea = document.getElementById('imageUploadArea');
  if (uploadArea) uploadArea.style.display = 'block';
  updateTokenDisplay();
}

// ============================================================
// SHOPPING CART SYSTEM
// ============================================================
function addToCartFromCard(e, adId) {
  if (e) e.stopPropagation();
  const ad = allAds.find(a => a.id === adId);
  if (!ad) return;

  const exist = cartItems.find(i => i.id === ad.id);
  if (exist) {
    exist.quantity++;
  } else {
    cartItems.push({
      id: ad.id,
      productName: ad.productName,
      productPrice: ad.productPrice,
      imageURL: ad.imageURL,
      sellerUID: ad.sellerUID,
      sellerUsername: ad.sellerUsername,
      quantity: 1
    });
  }

  updateCartBadges();
  saveCartToLocalStorage();
  showNotification(`Added "${ad.productName}" to cart!`, 'success');
}

function updateCartBadges() {
  const count = cartItems.reduce((s, i) => s + (i.quantity || 1), 0);
  const headerCount = document.getElementById('cartCount');
  const bottomCount = document.getElementById('bottomCartCount');

  if (headerCount) headerCount.textContent = count;
  if (bottomCount) {
    bottomCount.textContent = count;
    bottomCount.style.display = count > 0 ? 'inline-block' : 'none';
  }
}

function displayCart() {
  const container = document.getElementById('cartItems');
  const summary = document.getElementById('cartSummary');
  if (!container) return;

  if (cartItems.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i class="fa-solid fa-cart-arrow-down"></i></div>
        <p class="empty-title">Your cart is empty</p>
        <p class="empty-sub">Explore the marketplace and tap "Cart" on items you like</p>
        <button type="button" class="btn-primary mt-12" style="max-width: 220px; margin: 12px auto 0;" onclick="window.showMarketView('browse')">
          <i class="fa-solid fa-shop"></i> Explore Marketplace
        </button>
      </div>
    `;
    if (summary) summary.style.display = 'none';
    return;
  }

  container.innerHTML = cartItems.map(item => {
    const imageUrl = item.imageURL || 'logo.jpg';
    return `
      <div class="cart-item">
        <img src="${imageUrl}" class="cart-item-image" alt="${escapeHtml(item.productName)}" onerror="this.onerror=null;this.src='logo.jpg';">
        <div class="cart-item-content">
          <div class="cart-item-name">${escapeHtml(item.productName)}</div>
          <div class="cart-item-price">$${parseFloat(item.productPrice || 0).toFixed(2)}</div>
        </div>
        <div class="cart-item-actions">
          <div class="qty-control">
            <button type="button" class="qty-btn" onclick="window.updateCartItemQuantity('${item.id}', ${item.quantity - 1})">−</button>
            <span class="qty-input">${item.quantity}</span>
            <button type="button" class="qty-btn" onclick="window.updateCartItemQuantity('${item.id}', ${item.quantity + 1})">+</button>
          </div>
          <button type="button" class="remove-cart-btn" onclick="window.removeFromCart('${item.id}')" title="Remove">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');

  const sub = cartItems.reduce((s, i) => s + (i.productPrice * i.quantity), 0);
  const subtotalEl = document.getElementById('subtotal');
  const totalEl = document.getElementById('totalAmount');
  if (subtotalEl) subtotalEl.textContent = '$' + sub.toFixed(2);
  if (totalEl) totalEl.textContent = '$' + sub.toFixed(2);
  if (summary) summary.style.display = 'flex';
}

function updateCartItemQuantity(id, qty) {
  const item = cartItems.find(i => i.id === id);
  if (item) {
    if (qty <= 0) {
      removeFromCart(id);
    } else {
      item.quantity = qty;
      updateCartBadges();
      saveCartToLocalStorage();
      displayCart();
    }
  }
}

function removeFromCart(id) {
  cartItems = cartItems.filter(i => i.id !== id);
  updateCartBadges();
  saveCartToLocalStorage();
  displayCart();
  showNotification('Item removed from cart.', 'info');
}

function saveCartToLocalStorage() {
  localStorage.setItem('nexchatCart', JSON.stringify(cartItems));
}

function loadCartFromLocalStorage() {
  const s = localStorage.getItem('nexchatCart');
  if (s) {
    try {
      cartItems = JSON.parse(s);
      if (!Array.isArray(cartItems)) cartItems = [];
    } catch (e) {
      cartItems = [];
    }
  } else {
    cartItems = [];
  }
  updateCartBadges();
}

// ============================================================
// DELETE ADVERTISEMENT
// ============================================================
async function deleteAd(e, id) {
  if (e) e.stopPropagation();
  if (!currentUser || !userUID) {
    showNotification('Please sign in to delete your advertisement.', 'error');
    return;
  }
  if (!db || !deleteDocFn || !docFn) {
    showNotification('Marketplace backend unavailable.', 'error');
    return;
  }
  if (confirm('Are you sure you want to delete this advertisement?')) {
    try {
      await deleteDocFn(docFn(db, 'advertisements', id));
      showNotification('Advertisement deleted.', 'info');
      loadUserAds();
      loadAllAds(true);
    } catch (err) {
      showNotification('Failed to delete ad: ' + err.message, 'error');
    }
  }
}

// ============================================================
// CLEANUP EXPIRED ADS (OWNER-SCOPED TO PREVENT CROSS-SELLER PERMISSION-DENIED)
// ============================================================
async function checkExpiredAds() {
  if (!currentUser || !userUID || !db || !getDocsFn || !queryFn || !collectionFn || !whereFn || !deleteDocFn) {
    return;
  }
  try {
    const snap = await getDocsFn(queryFn(collectionFn(db, 'advertisements'), whereFn('sellerUID', '==', userUID)));
    const nowMs = Date.now();
    const deletions = [];
    snap.forEach(d => {
      const data = d.data();
      if (data.sellerUID !== userUID) return;
      const exp = parseAdExpiry(data.expiresAt);
      if (exp && exp.getTime() <= nowMs) {
        deletions.push(deleteDocFn(d.ref).catch(() => {}));
      }
    });
    if (deletions.length > 0) {
      await Promise.allSettled(deletions);
    }
  } catch (err) {
    // Ignore background expiry failures
  }
}

// ============================================================
// NOTIFICATIONS & STATUS HELPERS
// ============================================================
function showNotification(msg, type = 'info') {
  const c = document.getElementById('notificationContainer');
  if (!c) return;
  const n = document.createElement('div');
  n.className = `notification ${type}`;
  const icon = type === 'success' ? '<i class="fa-solid fa-circle-check"></i>' : (type === 'error' ? '<i class="fa-solid fa-circle-exclamation"></i>' : '<i class="fa-solid fa-bell"></i>');
  n.innerHTML = `${icon} <span>${escapeHtml(msg)}</span>`;
  c.appendChild(n);
  setTimeout(() => n.remove(), 3200);
}

function showStatus(msg, type = 'info') {
  const el = document.getElementById('uploadStatus');
  if (!el) return;
  el.textContent = msg;
  el.className = `status-message ${type}`;
  el.style.display = 'block';
  if (type !== 'loading') {
    setTimeout(() => { if (el) el.style.display = 'none'; }, 3000);
  }
}

// Expose globals for inline HTML event handlers
window.addToCartFromCard = addToCartFromCard;
window.contactSeller = contactSeller;
window.viewAdDetail = viewAdDetail;
window.deleteAd = deleteAd;
window.updateCartItemQuantity = updateCartItemQuantity;
window.removeFromCart = removeFromCart;
window.retryMarketLoad = retryMarketLoad;

if (typeof window !== 'undefined' && (window.__NEX_DEBUG === true || window.localStorage?.getItem('nex_debug_logs') === '1')) {
  console.log(' NEXCHAT Marketplace Initialized');
}
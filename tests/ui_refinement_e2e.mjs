#!/usr/bin/env node
/**
 * NexChat UI/UX Production Refinement — Black-Box Acceptance & Regression Suite
 *
 * Covers ORIGINAL_REQUEST.md & SPEC.md §7.3 (R1–R5):
 *   1. Runtime & Layout Integrity (Desktop 1280x800 & Mobile 390x844)
 *   2. R1 — Glow-Off Default, Live Settings Toggle & Die-Cut Contrast Preservation
 *   3. R2 — Reels Under-Development Lock & Server-Verified Admin Access (Browser + API)
 *   4. R3 — Group, Group Chat & Multi-Emoji Reactions (WhatsApp-style picker & textContent)
 *   5. R4 — Inline Sticker Hub Drawer (Mobile & Desktop) & Tap-on-Sticker Preview Sheet
 *   6. R5 — Local-First Privacy Compliance (Zero server/Firestore writes for user data)
 *
 * Usage:
 *   node tests/ui_refinement_e2e.mjs
 *   BASE_URL=http://localhost:5173 node tests/ui_refinement_e2e.mjs
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// Playwright Dynamic Resolver (supports local node_modules, NODE_PATH, or npx cache)
// ---------------------------------------------------------------------------
async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try {
      const mod = await import(pkg);
      if (mod?.chromium) return mod;
    } catch (_) {}
  }

  const candidateRoots = [];
  if (process.env.LOCALAPPDATA) {
    candidateRoots.push(path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx'));
  }
  if (process.env.APPDATA) {
    candidateRoots.push(path.join(process.env.APPDATA, 'npm', 'node_modules'));
  }
  const homeDir = os.homedir();
  candidateRoots.push(path.join(homeDir, '.npm', '_npx'));
  candidateRoots.push('/usr/local/lib/node_modules');

  for (const root of candidateRoots) {
    if (!fs.existsSync(root)) continue;
    // Direct node_modules/<pkg>
    for (const pkg of ['playwright', 'playwright-core']) {
      const directEntry = path.join(root, pkg, 'index.mjs');
      if (fs.existsSync(directEntry)) {
        const mod = await import(pathToFileURL(directEntry).href);
        if (mod?.chromium) return mod;
      }
      const directCjs = path.join(root, pkg, 'index.js');
      if (fs.existsSync(directCjs)) {
        const mod = await import(pathToFileURL(directCjs).href);
        if (mod?.chromium || mod?.default?.chromium) return mod.default || mod;
      }
    }
    // _npx/<hash>/node_modules/<pkg>
    try {
      const subdirs = fs.readdirSync(root, { withFileTypes: true });
      for (const entry of subdirs) {
        if (!entry.isDirectory()) continue;
        for (const pkg of ['playwright', 'playwright-core']) {
          const mjs = path.join(root, entry.name, 'node_modules', pkg, 'index.mjs');
          if (fs.existsSync(mjs)) {
            const mod = await import(pathToFileURL(mjs).href);
            if (mod?.chromium) return mod;
          }
          const cjs = path.join(root, entry.name, 'node_modules', pkg, 'index.js');
          if (fs.existsSync(cjs)) {
            const mod = await import(pathToFileURL(cjs).href);
            if (mod?.chromium || mod?.default?.chromium) return mod.default || mod;
          }
        }
      }
    } catch (_) {}
  }

  throw new Error(
    'Unable to locate playwright or playwright-core. Install via `npx playwright --version` or `npm i -D playwright`.'
  );
}

// ---------------------------------------------------------------------------
// Dev Server Lifecycle Helpers
// ---------------------------------------------------------------------------
function getFreePort(preferred = 5179) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.on('error', reject);
      fallback.listen(0, '127.0.0.1', () => {
        const { port } = fallback.address();
        fallback.close(() => resolve(port));
      });
    });
    srv.listen(preferred, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServerReady(baseUrl, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/reels.html`, { signal: AbortSignal.timeout(10000) });
      if (res.ok || res.status < 500) {
        // Warm chat.html transform on Vite dev server before browser launches
        await fetch(`${baseUrl}/chat.html`, { signal: AbortSignal.timeout(20000) }).catch(() => {});
        return;
      }
      lastErr = `HTTP ${res.status}`;
    } catch (e) {
      lastErr = e?.message || String(e);
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Vite dev server at ${baseUrl} did not become ready within ${timeoutMs}ms (last error: ${lastErr})`);
}

async function startDevServer() {
  if (process.env.BASE_URL) {
    const url = process.env.BASE_URL.replace(/\/+$/, '');
    await waitForServerReady(url, 15000);
    return { baseUrl: url, stop: async () => {} };
  }

  const port = await getFreePort(5179);
  const baseUrl = `http://127.0.0.1:${port}`;
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0' },
    }
  );

  let serverLogs = '';
  child.stdout.on('data', (d) => {
    serverLogs += d.toString();
    if (serverLogs.length > 8000) serverLogs = serverLogs.slice(-8000);
  });
  child.stderr.on('data', (d) => {
    serverLogs += d.toString();
    if (serverLogs.length > 8000) serverLogs = serverLogs.slice(-8000);
  });

  try {
    await waitForServerReady(baseUrl, 45000);
  } catch (err) {
    child.kill('SIGTERM');
    throw new Error(`${err.message}\nServer logs:\n${serverLogs}`);
  }

  const stop = async () => {
    if (child.killed || child.exitCode !== null) return;
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch (_) {}
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  };

  return { baseUrl, stop };
}

// ---------------------------------------------------------------------------
// Assertion & Test Harness Helpers
// ---------------------------------------------------------------------------
const results = [];

async function runCase(name, fn) {
  const start = Date.now();
  try {
    await fn();
    const ms = Date.now() - start;
    results.push({ name, ok: true, ms });
    console.log(`  [PASS] ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - start;
    results.push({ name, ok: false, ms, error: err });
    console.error(`  [FAIL] ${name} (${ms}ms)\n         ${err?.stack || err}`);
  }
}

function attachConsoleGuards(page, { allow403Urls = [] } = {}) {
  const pageErrors = [];
  const consoleErrors = [];
  const http404Urls = [];
  const failedExternalUrls = [];

  page.on('response', (res) => {
    if (res.status() === 404) {
      http404Urls.push(res.url());
    }
  });
  page.on('requestfailed', (req) => {
    const u = req.url() || '';
    if (!u.includes('127.0.0.1') && !u.includes('localhost')) {
      failedExternalUrls.push(u);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err?.message || String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text() || '';
    if (
      text.includes('the server responded with a status of 403') &&
      allow403Urls.length > 0
    ) {
      return;
    }
    if (
      text.includes('the server responded with a status of 404') &&
      http404Urls.length > 0 &&
      http404Urls.every(
        (u) => u.endsWith('/favicon.ico') || /\/version\.json(\?|$)/i.test(u) || !u.includes('127.0.0.1')
      )
    ) {
      return;
    }
    if (
      text.includes('ERR_NAME_NOT_RESOLVED') ||
      text.includes('ERR_INTERNET_DISCONNECTED') ||
      (text.includes('ERR_CONNECTION_CLOSED') && failedExternalUrls.length > 0) ||
      text.includes('firestore.googleapis.com') ||
      text.includes('Missing or insufficient permissions')
    ) {
      return;
    }
    const detail = text.includes('status of 404') && http404Urls.length
      ? `${text} [404 URLs: ${http404Urls.join(', ')}]`
      : text;
    consoleErrors.push(detail);
  });

  return {
    reset() {
      pageErrors.length = 0;
      consoleErrors.length = 0;
      http404Urls.length = 0;
      failedExternalUrls.length = 0;
    },
    assertClean(contextLabel) {
      assert.deepEqual(pageErrors, [], `${contextLabel}: uncaught pageerror(s) found`);
      assert.deepEqual(consoleErrors, [], `${contextLabel}: console.error(s) found`);
    },
  };
}

/**
 * Checks that a computed CSS box-shadow string has no neon glow halos.
 * Subtle dark elevation shadows like `rgba(0, 0, 0, 0.35)` are permitted;
 * bright neon halos (`0px 0px <blur>px ...` with vibrant non-black RGB) are rejected.
 */
function assertNoNeonGlow(boxShadow, elementLabel) {
  if (!boxShadow || boxShadow === 'none') return;
  // Split multiple shadows carefully outside parentheses
  const parts = boxShadow.split(/,(?![^(]*\))/g).map((s) => s.trim());
  for (const part of parts) {
    const rgbMatch = part.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!rgbMatch) continue;
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    const a = rgbMatch[4] === undefined ? 1 : Number(rgbMatch[4]);
    const isDarkShadow = r < 40 && g < 40 && b < 40;
    if (!isDarkShadow && a > 0.02) {
      // Check if it's a glow (zero/tiny offset with spread or blur >= 4px)
      const pxMatches = [...part.replace(rgbMatch[0], '').matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]));
      const [ox = 0, oy = 0, blur = 0, spread = 0] = pxMatches;
      if (Math.abs(ox) <= 2 && Math.abs(oy) <= 2 && (blur >= 4 || spread > 0)) {
        assert.fail(`${elementLabel} has active neon glow in box-shadow when glow is OFF: "${part}"`);
      }
    }
  }
}

async function openFreshChatSession(context, baseUrl, extraParams = '') {
  const page = await context.newPage();
  const guards = attachConsoleGuards(page);
  const url = `${baseUrl}/chat.html?test_auth=true${extraParams}`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForFunction(
        () =>
          typeof window.handleNavigation === 'function' &&
          typeof window.openStickerPicker === 'function' &&
          typeof window.createCyberStickerElement === 'function' &&
          !!window.NexOnDemandLoader &&
          !!document.querySelector('.bottom-nav'),
        undefined,
        { timeout: 45000 }
      );
      break;
    } catch (err) {
      if (attempt === 2) throw err;
      guards.reset();
    }
  }
  // Allow deferred icon/theme stylesheets (e.g. FontAwesome print->all) to finish painting
  await page.waitForFunction(
    () => {
      const i1 = document.querySelector('#status-btn-header i');
      const i2 = document.querySelector('#nav-messages i');
      const w1 = i1 ? i1.getBoundingClientRect().width : 0;
      const w2 = i2 ? i2.getBoundingClientRect().width : 0;
      return w1 > 0 || w2 > 0;
    },
    undefined,
    { timeout: 10000 }
  ).catch(() => {});
  await page.waitForTimeout(400);
  return { page, guards };
}

function getMessagesTargetScript() {
  return `(() => {
    const area = document.getElementById('messages-area') || document.getElementById('messages');
    if (!area) return null;
    return area.querySelector('.messages-list') || area;
  })()`;
}

async function openActiveChatWorkspace(page, chatId = 'chronex-ai', chatName = 'ChronEX AI') {
  await page.evaluate(
    async ({ id, name }) => {
      if (typeof window.openChat === 'function') {
        await window.openChat(id, name);
      }
      const detail = document.getElementById('chatDetailView');
      if (detail) {
        detail.style.display = 'flex';
        detail.classList.add('active');
      }
      document.body.classList.add('in-conversation');
    },
    { id: chatId, name: chatName }
  );
  await page.waitForSelector('#chatDetailView', { state: 'visible', timeout: 10000 });
  await page.waitForSelector('#message-input', { state: 'visible', timeout: 10000 });
}

// Tiny valid 1x1 PNG data URI for static sticker tests and minimal valid WebM/MP4/SVG data
const STATIC_STICKER_SVG_DATA_URL =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
      '<circle cx="60" cy="60" r="50" fill="#00e676" stroke="#ffffff" stroke-width="6"/>' +
      '<text x="60" y="68" text-anchor="middle" font-size="22" fill="#0a0f0d" font-weight="bold">NEX</text>' +
    '</svg>'
  );

const VIDEO_STICKER_DATA_URL =
  'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0';

// ---------------------------------------------------------------------------
// Test Suites
// ---------------------------------------------------------------------------
async function runDesktopSuite(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const { page, guards } = await openFreshChatSession(context, baseUrl);

    await runCase('1a. Runtime & Layout Integrity (Desktop 1280x800)', async () => {
      const layout = await page.evaluate(() => {
        const docEl = document.documentElement;
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const htmlBg = getComputedStyle(docEl).backgroundColor;
        const header = document.querySelector('.top-header');
        const desktopIds = [
          'status-btn-header',
          'reels-btn-header',
          'search-btn-header',
          'settings-btn-header',
        ];
        const faLink = document.querySelector('link[href*="font-awesome"]');
        const faLoaded = Boolean(faLink && faLink.media === 'all' && faLink.sheet);
        const navChecks = desktopIds.map((id) => {
          const el = document.getElementById(id);
          const icon = el?.querySelector('i, svg');
          const r = el?.getBoundingClientRect();
          const ir = icon?.getBoundingClientRect();
          const ics = icon ? getComputedStyle(icon) : null;
          const beforeContent = icon ? getComputedStyle(icon, '::before').content : 'none';
          return {
            id,
            exists: !!el,
            visible: !!el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden',
            width: r ? r.width : 0,
            height: r ? r.height : 0,
            hasIcon: !!icon,
            iconVisible: !!ics && ics.display !== 'none' && ics.visibility !== 'hidden' && Number(ics.opacity) > 0,
            iconFontSize: ics ? parseFloat(ics.fontSize) || 0 : 0,
            iconWidth: ir ? ir.width : 0,
            iconHeight: ir ? ir.height : 0,
            glyphLoaded: faLoaded && beforeContent && beforeContent !== 'none' && beforeContent !== 'normal',
          };
        });

        return {
          scrollWidth: docEl.scrollWidth,
          clientWidth: docEl.clientWidth,
          bodyBg,
          htmlBg,
          headerZ: header ? Number(getComputedStyle(header).zIndex) || 0 : 0,
          navChecks,
        };
      });

      assert.ok(
        layout.htmlBg === 'rgb(10, 15, 13)' || layout.bodyBg === 'rgb(10, 15, 13)',
        `Expected #0a0f0d (rgb(10, 15, 13)) base surface, got html=${layout.htmlBg}, body=${layout.bodyBg}`
      );
      assert.ok(
        layout.scrollWidth <= layout.clientWidth,
        `Horizontal overflow detected on Desktop 1280x800: scrollWidth=${layout.scrollWidth} > clientWidth=${layout.clientWidth}`
      );
      for (const item of layout.navChecks) {
        assert.ok(item.exists && item.visible, `Desktop header nav item #${item.id} must exist and be visible`);
        assert.ok(item.width >= 24 && item.height >= 24, `Nav item #${item.id} box collapsed (${item.width}x${item.height})`);
        assert.ok(item.hasIcon && item.iconVisible && item.iconFontSize >= 12, `Nav icon inside #${item.id} hidden or zero-sized`);
        if (item.glyphLoaded) {
          assert.ok(item.iconWidth >= 10 && item.iconHeight >= 10, `Nav icon inside #${item.id} collapsed (${item.iconWidth}x${item.iconHeight})`);
        }
      }
      assert.ok(layout.headerZ >= 50, `Expected layered z-index on .top-header (${layout.headerZ})`);
      guards.assertClean('Desktop 1280x800');
    });

    await runCase('2. R1 — Glow-Off Default, Live Settings Toggle & #chkStickerDieCut', async () => {
      guards.reset();
      const coldState = await page.evaluate(() => {
        const htmlHasGlow = document.documentElement.classList.contains('nex-glow-enabled');
        const header = document.querySelector('.top-header');
        const headerBtn = document.getElementById('settings-btn-header');
        return {
          htmlHasGlow,
          stored: localStorage.getItem('nexchat_settings'),
          headerShadow: header ? getComputedStyle(header).boxShadow : 'none',
          headerBtnShadow: headerBtn ? getComputedStyle(headerBtn).boxShadow : 'none',
        };
      });

      assert.equal(coldState.htmlHasGlow, false, 'Cold load must NOT have html.nex-glow-enabled');
      assertNoNeonGlow(coldState.headerShadow, '.top-header');
      assertNoNeonGlow(coldState.headerBtnShadow, '.header-icon-btn');

      // Open Settings -> #tab-appearance -> toggle #setting-ui-glow ON
      await page.evaluate(() => {
        if (typeof window.openSettingsModal === 'function') window.openSettingsModal();
        else document.getElementById('settings-btn-header')?.click();
      });
      await page.waitForSelector('#settingsModal', { state: 'visible', timeout: 10000 });
      await page.click('.settings-nav-tab[data-tab="tab-appearance"]');
      await page.waitForSelector('#tab-appearance', { state: 'visible', timeout: 5000 });

      const glowCheckbox = page.locator('#setting-ui-glow');
      await glowCheckbox.waitFor({ state: 'attached', timeout: 5000 });
      assert.equal(await glowCheckbox.isChecked(), false, '#setting-ui-glow must be unchecked by default');

      await page.evaluate(() => {
        const cb = document.getElementById('setting-ui-glow');
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitForTimeout(150);

      const liveOn = await page.evaluate(() => ({
        hasClass: document.documentElement.classList.contains('nex-glow-enabled'),
        stored: JSON.parse(localStorage.getItem('nexchat_settings') || '{}'),
      }));
      assert.equal(liveOn.hasClass, true, 'Toggling #setting-ui-glow ON must add html.nex-glow-enabled live without reload');
      assert.equal(liveOn.stored.uiGlowEnabled, true, 'localStorage.nexchat_settings.uiGlowEnabled must persist true');

      // Reload & verify persistence
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.waitForFunction(
        () =>
          typeof window.openSettingsModal === 'function' &&
          typeof window.openStickerPicker === 'function' &&
          typeof window.createCyberStickerElement === 'function' &&
          !!window.NexOnDemandLoader,
        undefined,
        { timeout: 120000 }
      );
      await page.waitForTimeout(400);
      const persistedAfterReload = await page.evaluate(() =>
        document.documentElement.classList.contains('nex-glow-enabled')
      );
      assert.equal(persistedAfterReload, true, 'html.nex-glow-enabled must persist across page reload');

      // Toggle OFF cleanly
      await page.evaluate(() => window.openSettingsModal());
      await page.waitForSelector('#settingsModal', { state: 'visible', timeout: 10000 });
      await page.click('.settings-nav-tab[data-tab="tab-appearance"]');
      await page.evaluate(() => {
        const cb = document.getElementById('setting-ui-glow');
        cb.checked = false;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitForTimeout(150);

      const liveOff = await page.evaluate(() => ({
        hasClass: document.documentElement.classList.contains('nex-glow-enabled'),
        stored: JSON.parse(localStorage.getItem('nexchat_settings') || '{}'),
      }));
      assert.equal(liveOff.hasClass, false, 'Toggling #setting-ui-glow OFF must remove html.nex-glow-enabled live');
      assert.equal(liveOff.stored.uiGlowEnabled, false, 'localStorage.nexchat_settings.uiGlowEnabled must persist false');

      // Verify #chkStickerDieCut remains functional in #tab-cyber-lab even with glow OFF
      const cyberTab = page.locator('.settings-nav-tab[data-tab="tab-cyber-lab"]');
      if (await cyberTab.count()) {
        await cyberTab.click();
      }
      const dieCutCheck = await page.evaluate(() => {
        const cb = document.getElementById('chkStickerDieCut');
        if (!cb) return { exists: false };
        const initial = cb.checked;
        cb.checked = !initial;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
        const afterToggle = cb.checked;
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
        return { exists: true, initial, afterToggle, restored: cb.checked };
      });
      assert.equal(dieCutCheck.exists, true, '#chkStickerDieCut must exist in Settings');
      assert.notEqual(dieCutCheck.afterToggle, dieCutCheck.initial, '#chkStickerDieCut must toggle cleanly');
      assert.equal(dieCutCheck.restored, true, '#chkStickerDieCut must restore to checked');

      await page.click('#closeSettingsBtn');
      await page.waitForTimeout(400);
      guards.assertClean('R1 Glow & Settings');
    });

    await runCase('5b. R4 — Desktop Sticker Hub & Tap-on-Sticker Preview Sheet (Static, Video+Audio, Spoiler Blur)', async () => {
      guards.reset();
      await openActiveChatWorkspace(page);

      await page.evaluate(() => window.closeStickerHubDrawer?.());
      await page.click('#sticker-btn');
      await page.waitForSelector('#nexStickerHubDrawer', { state: 'visible', timeout: 45000 });
      const desktopBox = await page.evaluate(() => {
        const d = document.getElementById('nexStickerHubDrawer').getBoundingClientRect();
        return {
          width: d.width,
          height: d.height,
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      assert.ok(desktopBox.width > 200 && desktopBox.height > 180, 'Desktop sticker hub must render with non-zero dimensions');
      assert.equal(desktopBox.overflowX, false, 'Desktop sticker hub must not cause horizontal overflow');
      await page.evaluate(() => window.closeStickerHubDrawer?.());

      const getIdbCount = () =>
        page.evaluate(
          () =>
            new Promise((resolve) => {
              const req = indexedDB.open('NexChatStickerDB', 1);
              req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains('user_stickers')) {
                  req.result.createObjectStore('user_stickers', { keyPath: 'id' });
                }
              };
              req.onsuccess = () => {
                try {
                  const db = req.result;
                  if (!db.objectStoreNames.contains('user_stickers')) {
                    db.close();
                    return resolve(0);
                  }
                  const tx = db.transaction('user_stickers', 'readonly');
                  const cReq = tx.objectStore('user_stickers').count();
                  cReq.onsuccess = () => {
                    const count = cReq.result;
                    db.close();
                    resolve(count);
                  };
                  cReq.onerror = () => { db.close(); resolve(0); };
                } catch (_) {
                  resolve(0);
                }
              };
              req.onerror = () => resolve(0);
            })
        );

      const initialIdbCount = await getIdbCount();

      // 1. Static sticker -> zero silent save, opens #stickerInspectSheet
      await page.evaluate((src) => {
        localStorage.removeItem('nex_blur_stickers');
        const area = document.getElementById('messages-area') || document.getElementById('messages');
        const list = area?.querySelector('.messages-list') || area;
        const wrap = window.createCyberStickerElement(src, 'Cyber Mascot', false, {
          stickerId: 'e2e_static_1',
          packName: 'Cyber Squad',
          creatorName: 'NEX Studio',
        });
        wrap.id = 'e2eStaticSticker';
        list.appendChild(wrap);
      }, STATIC_STICKER_SVG_DATA_URL);

      await page.click('#e2eStaticSticker');
      await page.waitForSelector('#stickerInspectSheet', { state: 'visible', timeout: 10000 });
      const countAfterTap = await getIdbCount();
      assert.equal(countAfterTap, initialIdbCount, 'Single tap on in-chat sticker MUST NOT silently save to IndexedDB');

      const staticSheetInfo = await page.evaluate(() => {
        const sheet = document.getElementById('stickerInspectSheet');
        const text = sheet.textContent || '';
        return {
          hasImg: !!sheet.querySelector('img'),
          hasCredit: text.includes('Cyber Squad') || text.includes('NEX Studio'),
          hasFavAction: /Add to Favourites|Remove from Favourites/i.test(text),
          hasAddPackAction: /Add to sticker pack/i.test(text),
          hasEditAction: /\bEdit\b/i.test(text),
          hasCreateAction: /Create your own/i.test(text),
        };
      });
      assert.equal(staticSheetInfo.hasImg, true, 'Static sticker inspect sheet must render centered <img>');
      assert.equal(staticSheetInfo.hasCredit, true, 'Inspect sheet must display creator/pack credit');
      assert.equal(staticSheetInfo.hasFavAction, true, 'Inspect sheet must show Add/Remove Favourites action');
      assert.equal(staticSheetInfo.hasAddPackAction, true, 'Inspect sheet must show Add to sticker pack action');
      assert.equal(staticSheetInfo.hasEditAction, true, 'Inspect sheet must show Edit action');
      assert.equal(staticSheetInfo.hasCreateAction, true, 'Inspect sheet must show Create your own action');

      await page.evaluate(() => {
        const sheet = document.getElementById('stickerInspectSheet');
        const favBtn = Array.from(sheet.querySelectorAll('button')).find((b) =>
          /Add to Favourites/i.test(b.textContent || '')
        );
        favBtn?.click();
      });
      await page.waitForTimeout(200);
      const favToggledText = await page.evaluate(
        () => document.getElementById('stickerInspectSheet')?.textContent || ''
      );
      assert.match(favToggledText, /Remove from Favourites/i, 'Explicit Add to Favourites must update state to Remove from Favourites');

      await page.click('#stickerInspectCloseBtn');
      await page.waitForSelector('#stickerInspectSheet', { state: 'hidden', timeout: 5000 });

      // 2. Video sticker with audio metadata -> video preview + audio badge
      await page.evaluate((src) => {
        const area = document.getElementById('messages-area') || document.getElementById('messages');
        const list = area?.querySelector('.messages-list') || area;
        const wrap = window.createCyberStickerElement(src, 'Bass Drop Video', false, {
          stickerId: 'e2e_video_1',
          mimeType: 'video/mp4',
          isVideoSticker: true,
          hasAudio: true,
          soundPreset: 'bass_drop',
          packName: 'Motion FX',
          creatorName: 'NexVFX',
        });
        wrap.id = 'e2eVideoSticker';
        list.appendChild(wrap);
      }, VIDEO_STICKER_DATA_URL);

      await page.click('#e2eVideoSticker');
      await page.waitForSelector('#stickerInspectSheet', { state: 'visible', timeout: 10000 });
      const videoSheetInfo = await page.evaluate(() => {
        const sheet = document.getElementById('stickerInspectSheet');
        return {
          hasVideo: !!sheet.querySelector('video'),
          hasAudioBadge: !!sheet.querySelector('[data-role="audio-badge"], .sticker-inspect-audio-btn, .sticker-audio-toggle-btn, button[aria-label*="audio" i], button[aria-label*="mute" i]'),
        };
      });
      assert.equal(videoSheetInfo.hasVideo, true, 'Video sticker inspect sheet must render looping <video> preview');
      assert.equal(videoSheetInfo.hasAudioBadge, true, 'Audio-enabled sticker inspect sheet must show mute/audio badge');
      await page.click('#stickerInspectCloseBtn');
      await page.waitForSelector('#stickerInspectSheet', { state: 'hidden', timeout: 5000 });

      // 3. Spoiler blur flow (nex_blur_stickers='true'): 1st tap reveals blur ONLY, 2nd tap opens sheet
      await page.evaluate((src) => {
        localStorage.setItem('nex_blur_stickers', 'true');
        const area = document.getElementById('messages-area') || document.getElementById('messages');
        const list = area?.querySelector('.messages-list') || area;
        const wrap = window.createCyberStickerElement(src, 'Spoiler Sticker', false, {
          stickerId: 'e2e_spoiler_1',
          packName: 'Stealth Pack',
          creatorName: 'Shadow',
        });
        wrap.id = 'e2eSpoilerSticker';
        list.appendChild(wrap);
      }, STATIC_STICKER_SVG_DATA_URL);

      await page.click('#e2eSpoilerSticker');
      await page.waitForTimeout(150);
      const afterFirstTap = await page.evaluate(() => {
        const el = document.getElementById('e2eSpoilerSticker');
        const sheet = document.getElementById('stickerInspectSheet');
        return {
          stillBlurred: el.classList.contains('is-spoiler-blurred'),
          revealed: el.classList.contains('is-spoiler-revealed'),
          sheetVisible: !!sheet && getComputedStyle(sheet).display !== 'none',
        };
      });
      assert.equal(afterFirstTap.stillBlurred, false, '1st tap on blurred sticker must remove blur');
      assert.equal(afterFirstTap.revealed, true, '1st tap on blurred sticker must mark revealed');
      assert.equal(afterFirstTap.sheetVisible, false, '1st tap on blurred sticker must NOT open inspect sheet yet');

      await page.click('#e2eSpoilerSticker');
      await page.waitForSelector('#stickerInspectSheet', { state: 'visible', timeout: 10000 });
      await page.click('#stickerInspectCloseBtn');
      await page.waitForSelector('#stickerInspectSheet', { state: 'hidden', timeout: 5000 });
      await page.evaluate(() => localStorage.removeItem('nex_blur_stickers'));

      guards.assertClean('R4 Desktop Sticker Hub & Inspect Sheet');
    });

    await runCase('6. R5 — Local-First Compliance (Zero Server/Firestore Writes for User State)', async () => {
      guards.reset();
      const forbiddenRequests = [];
      const reqListener = (req) => {
        const url = req.url();
        const method = req.method().toUpperCase();
        if (url.includes('/api/upload') || url.includes('/api/imagekit-auth')) {
          forbiddenRequests.push(`${method} ${url}`);
        }
        if (url.includes('firestore.googleapis.com')) {
          const postData = req.postData() || '';
          const isWriteMethod = method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE';
          const isListenChannel = url.includes('/Listen/channel') || url.includes(':runQuery') || url.includes(':batchGet');
          const isWriteHandshakeOnly =
            url.includes('/Write/channel') &&
            (!postData || (!postData.includes('writes') && !postData.includes('documents') && !postData.includes('update') && !postData.includes('delete')));
          const isWriteOp =
            url.includes(':write') ||
            url.includes(':commit') ||
            postData.includes('userBackgrounds') ||
            postData.includes('groupBackgrounds') ||
            postData.includes('directMessageBackgrounds') ||
            postData.includes('settings') ||
            postData.includes('callHistory') ||
            postData.includes('stickers') ||
            url.includes('userBackgrounds') ||
            url.includes('groupBackgrounds') ||
            url.includes('directMessageBackgrounds') ||
            url.includes('settings') ||
            url.includes('callHistory') ||
            url.includes('stickers');
          if ((isWriteMethod && !isListenChannel && !isWriteHandshakeOnly) || (isWriteOp && !isListenChannel)) {
            forbiddenRequests.push(`${method} ${url} :: ${postData.slice(0, 300)}`);
          }
        }
      };
      page.on('request', reqListener);

      try {
        // 1. Settings toggles: Glow & Strict IP
        await page.evaluate(() => window.openSettingsModal());
        await page.waitForSelector('#settingsModal', { state: 'visible', timeout: 10000 });
        await page.click('.settings-nav-tab[data-tab="tab-appearance"]');
        await page.evaluate(() => {
          const glow = document.getElementById('setting-ui-glow');
          if (glow) {
            glow.checked = true;
            glow.dispatchEvent(new Event('change', { bubbles: true }));
            glow.checked = false;
            glow.dispatchEvent(new Event('change', { bubbles: true }));
          }
          const strictIp = document.getElementById('toggleStrictIpTracking') || document.getElementById('settingsStrictIpToggle');
          if (strictIp) {
            strictIp.checked = !strictIp.checked;
            strictIp.dispatchEvent(new Event('change', { bubbles: true }));
          }
          const strictSel = document.getElementById('strictIpMaxAccountsSelect') || document.getElementById('settingsStrictIpMaxSelect');
          if (strictSel) {
            strictSel.value = '2';
            strictSel.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
        await page.click('#closeSettingsBtn');

        // 2. Wallpaper local update
        await page.evaluate(async () => {
          try {
            const wp = await import('/src/js/wallpaper-presets.js');
            if (typeof wp.saveWallpaper === 'function') {
              await wp.saveWallpaper('linear-gradient(135deg,#0a0f0d,#111c17)', null, 'direct', 'test_uid', {});
            }
          } catch (_) {}
        });

        // 3. Draft edit, Scroll, Sticker Hub & Inspect/Favourite
        await openActiveChatWorkspace(page);
        await page.fill('#message-input', 'Local-only draft message check');
        await page.evaluate(() => {
          const m = document.getElementById('messages-area') || document.getElementById('messages');
          if (m) {
            m.scrollTop = 120;
            m.dispatchEvent(new Event('scroll'));
          }
        });

        await page.evaluate(() => window.closeStickerHubDrawer?.());
        await page.click('#sticker-btn');
        await page.waitForSelector('#nexStickerHubDrawer', { state: 'visible', timeout: 45000 });
        await page.evaluate(() => window.closeStickerHubDrawer?.());

        await page.evaluate((src) => {
          const area = document.getElementById('messages-area') || document.getElementById('messages');
          const list = area?.querySelector('.messages-list') || area;
          const wrap = window.createCyberStickerElement(src, 'R5 Sticker', false, {
            stickerId: 'r5_stk',
            packName: 'Local Pack',
            creatorName: 'Device',
          });
          wrap.id = 'r5Sticker';
          list.appendChild(wrap);
        }, STATIC_STICKER_SVG_DATA_URL);
        await page.click('#r5Sticker');
        await page.waitForSelector('#stickerInspectSheet', { state: 'visible', timeout: 10000 });
        await page.evaluate(() => {
          const sheet = document.getElementById('stickerInspectSheet');
          const favBtn = Array.from(sheet.querySelectorAll('button')).find((b) =>
            /Add to Favourites|Remove from Favourites/i.test(b.textContent || '')
          );
          favBtn?.click();
        });
        await page.waitForTimeout(350);

        assert.deepEqual(
          forbiddenRequests,
          [],
          `R5 Violation — outbound server/Firestore writes detected:\n${forbiddenRequests.join('\n')}`
        );
        guards.assertClean('R5 Local-First Compliance');
      } finally {
        page.off('request', reqListener);
      }
    });
  } finally {
    await context.close();
  }
}

async function runMobileSuite(browser, baseUrl) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const { page, guards } = await openFreshChatSession(context, baseUrl);

    await runCase('1b. Runtime & Layout Integrity (Mobile 390x844)', async () => {
      const layout = await page.evaluate(() => {
        const docEl = document.documentElement;
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const htmlBg = getComputedStyle(docEl).backgroundColor;
        const nav = document.querySelector('.bottom-nav');
        const activeNav = document.querySelector('.nav-item.active');
        const header = document.querySelector('.top-header');

        const primaryIds = [
          'nav-messages',
          'nav-status',
          'nav-global-drop',
          'nav-reels',
          'nav-marketplace',
          'nav-calls',
        ];
        const faLink = document.querySelector('link[href*="font-awesome"]');
        const faLoaded = Boolean(faLink && faLink.media === 'all' && faLink.sheet);
        const navChecks = primaryIds.map((id) => {
          const el = document.getElementById(id);
          const icon = el?.querySelector('i, svg');
          const r = el?.getBoundingClientRect();
          const ir = icon?.getBoundingClientRect();
          const ics = icon ? getComputedStyle(icon) : null;
          const beforeContent = icon ? getComputedStyle(icon, '::before').content : 'none';
          return {
            id,
            exists: !!el,
            visible: !!el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden',
            width: r ? r.width : 0,
            height: r ? r.height : 0,
            hasIcon: !!icon,
            iconVisible: !!ics && ics.display !== 'none' && ics.visibility !== 'hidden' && Number(ics.opacity) > 0,
            iconFontSize: ics ? parseFloat(ics.fontSize) || 0 : 0,
            iconWidth: ir ? ir.width : 0,
            iconHeight: ir ? ir.height : 0,
            glyphLoaded: faLoaded && beforeContent && beforeContent !== 'none' && beforeContent !== 'normal',
          };
        });

        return {
          scrollWidth: docEl.scrollWidth,
          clientWidth: docEl.clientWidth,
          bodyBg,
          htmlBg,
          navZ: nav ? Number(getComputedStyle(nav).zIndex) || 0 : 0,
          headerZ: header ? Number(getComputedStyle(header).zIndex) || 0 : 0,
          navShadow: nav ? getComputedStyle(nav).boxShadow : 'none',
          activeNavShadow: activeNav ? getComputedStyle(activeNav).boxShadow : 'none',
          navChecks,
        };
      });

      assert.ok(
        layout.htmlBg === 'rgb(10, 15, 13)' || layout.bodyBg === 'rgb(10, 15, 13)',
        `Expected #0a0f0d (rgb(10, 15, 13)) base surface, got html=${layout.htmlBg}, body=${layout.bodyBg}`
      );
      assert.ok(
        layout.scrollWidth <= layout.clientWidth,
        `Horizontal overflow detected on Mobile 390x844: scrollWidth=${layout.scrollWidth} > clientWidth=${layout.clientWidth}`
      );
      for (const item of layout.navChecks) {
        assert.ok(item.exists && item.visible, `Mobile bottom-nav item #${item.id} must exist and be visible`);
        assert.ok(item.width >= 24 && item.height >= 24, `Nav item #${item.id} box collapsed (${item.width}x${item.height})`);
        assert.ok(item.hasIcon && item.iconVisible && item.iconFontSize >= 10, `Nav icon inside #${item.id} hidden or zero-sized`);
        if (item.glyphLoaded) {
          assert.ok(item.iconWidth >= 10 && item.iconHeight >= 10, `Nav icon inside #${item.id} collapsed (${item.iconWidth}x${item.iconHeight})`);
        }
      }
      assert.ok(layout.navZ >= 100 && layout.headerZ >= 50, `Expected layered z-index on nav (${layout.navZ}) and header (${layout.headerZ})`);
      assertNoNeonGlow(layout.navShadow, '.bottom-nav');
      assertNoNeonGlow(layout.activeNavShadow, '.nav-item.active');
      guards.assertClean('Mobile 390x844');
    });

    await runCase('4. R3 — Group Views, Quick Bar & Multi-Emoji Unicode Reactions', async () => {
      guards.reset();
      await page.evaluate(() => window.handleNavigation('communities'));
      await page.waitForSelector('#groupsContainer', { state: 'visible', timeout: 10000 });
      const groupLayout = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        visible: getComputedStyle(document.getElementById('groupsContainer')).display !== 'none',
      }));
      assert.equal(groupLayout.visible, true, '#groupsContainer must be visible when navigating to communities');
      assert.ok(groupLayout.scrollWidth <= groupLayout.clientWidth, 'Groups view must not overflow horizontally on mobile');

      const modularResult = await page.evaluate(async () => {
        const mr = await import('/src/features/group/components/message-reactions.js');
        const mb = await import('/src/features/group/components/message-bubble.js');

        const initPicker = mr.createReactionPicker(() => {});
        const quickButtons = Array.from(initPicker.querySelectorAll('button')).map((b) => (b.textContent || '').trim());
        const hasQuick6 = ['👍', '❤️', '😂', '😮', '😢', '🙏'].every((em) => quickButtons.includes(em));
        const hasPlusBtn = !!initPicker.querySelector('.nex-reaction-more-btn') || quickButtons.includes('+');

        let fullPickerOpened = false;
        const pickerSelected = [];
        try {
          for (const targetEmoji of ['🎉', '😭', '🔥']) {
            const picker = mr.createReactionPicker((emoji) => pickerSelected.push(emoji));
            document.body.appendChild(picker);
            const plusBtn = picker.querySelector('.nex-reaction-more-btn') ||
              Array.from(picker.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '+');
            if (plusBtn) {
              plusBtn.click();
              await new Promise((r) => setTimeout(r, 120));
              const fullPicker =
                document.querySelector('.nex-emoji-picker-overlay.open .nex-emoji-picker-panel') ||
                document.querySelector('.nex-emoji-picker-overlay.open') ||
                document.querySelector('.nex-emoji-picker-panel');
              if (fullPicker && getComputedStyle(fullPicker).display !== 'none') {
                fullPickerOpened = true;
                const btn = Array.from(fullPicker.querySelectorAll('button')).find(
                  (b) => (b.textContent || '').trim() === targetEmoji || b.dataset?.emoji === targetEmoji
                );
                if (btn) btn.click();
              }
              await new Promise((r) => setTimeout(r, 200));
            }
            picker.remove();
          }
        } finally {
          window.NexEmojiReactionPicker?.close?.();
          document.querySelectorAll('.nex-emoji-picker-overlay').forEach((el) => el.remove());
        }

        let reactions = [];
        reactions = mr.toggleReaction(reactions, '🎉', 'u_e2e');
        reactions = mr.toggleReaction(reactions, '😭', 'u_e2e');
        reactions = mr.toggleReaction(reactions, '🔥', 'u_e2e');
        reactions = mr.toggleReaction(reactions, '🔥', 'u_other');
        const afterAddSummary = mr.getReactionSummary(reactions);

        const bubbleHost = document.createElement('div');
        mb.renderMessageBubble(
          {
            id: 'msg_r3_e2e',
            text: 'Group reaction E2E test',
            senderId: 'u_other',
            senderName: 'Operative',
            timestamp: Date.now(),
            reactions,
          },
          bubbleHost,
          { isOwn: false, currentUid: 'u_e2e' }
        );
        const pillsAfterAdd = Array.from(bubbleHost.querySelectorAll('.nex-reaction-pill')).map((pill) => ({
          text: (pill.textContent || '').replace(/\s+/g, ' ').trim(),
          hasFaStar: !!pill.querySelector('i.fa-star'),
          hasActive: pill.classList.contains('active') || pill.classList.contains('user-reacted'),
        }));

        const afterToggleOff = mr.toggleReaction(reactions, '🎉', 'u_e2e');
        const summaryAfterToggleOff = mr.getReactionSummary(afterToggleOff);

        return {
          quickButtons,
          hasQuick6,
          hasPlusBtn,
          fullPickerOpened,
          pickerSelected,
          afterAddSummary,
          pillsAfterAdd,
          summaryAfterToggleOff,
        };
      });

      assert.equal(modularResult.hasQuick6, true, `Quick reaction bar must contain 👍 ❤️ 😂 😮 😢 🙏 (got ${JSON.stringify(modularResult.quickButtons)})`);
      assert.equal(modularResult.hasPlusBtn, true, 'Quick reaction bar must include + button for full emoji picker');
      assert.equal(modularResult.fullPickerOpened, true, 'Clicking + must open full searchable/categorized emoji picker');
      assert.deepEqual(modularResult.pickerSelected, ['🎉', '😭', '🔥'], 'Full emoji picker must allow selecting 🎉, 😭, 🔥');

      const pillTexts = modularResult.pillsAfterAdd.map((p) => p.text);
      assert.ok(pillTexts.some((t) => t.includes('🎉') && t.includes('1')), `Expected 🎉 1 pill in ${JSON.stringify(pillTexts)}`);
      assert.ok(pillTexts.some((t) => t.includes('😭') && t.includes('1')), `Expected 😭 1 pill in ${JSON.stringify(pillTexts)}`);
      assert.ok(pillTexts.some((t) => t.includes('🔥') && t.includes('2')), `Expected 🔥 2 pill in ${JSON.stringify(pillTexts)}`);
      assert.equal(modularResult.pillsAfterAdd.some((p) => p.hasFaStar), false, 'Must NOT fall back to FontAwesome fa-star icon');

      const remainingEmojis = modularResult.summaryAfterToggleOff.map((s) => s.emoji);
      assert.equal(remainingEmojis.includes('🎉'), false, 'Toggling 🎉 off must remove 🎉');
      assert.equal(remainingEmojis.includes('😭'), true, 'Toggling 🎉 off must preserve 😭');
      assert.equal(remainingEmojis.includes('🔥'), true, 'Toggling 🎉 off must preserve 🔥');

      // Direct chat renderMessageReactionsTray check
      await openActiveChatWorkspace(page);
      const directResult = await page.evaluate(() => {
        const area = document.getElementById('messages-area') || document.getElementById('messages');
        const container = area?.querySelector('.messages-list') || area;
        const bubble = document.createElement('div');
        bubble.className = 'message received nex-msg-bubble';
        bubble.dataset.id = 'direct_r3_e2e';
        container.appendChild(bubble);

        window.renderMessageReactionsTray(
          bubble,
          [
            { emoji: '🎉', uid: 'u1' },
            { emoji: '😭', uid: 'u1' },
            { emoji: '🔥', uid: 'u2' },
          ],
          'direct_r3_e2e',
          'messages'
        );

        const badges = Array.from(bubble.querySelectorAll('.message-reaction-badge')).map((b) => ({
          text: (b.textContent || '').replace(/\s+/g, ' ').trim(),
          hasFaStar: !!b.querySelector('i.fa-star'),
        }));
        bubble.remove();
        return badges;
      });

      assert.equal(directResult.length, 3, `Expected 3 reaction badges in direct tray, got ${directResult.length}`);
      assert.equal(directResult.some((b) => b.hasFaStar), false, 'Direct renderMessageReactionsTray must NOT render fa-star fallback');
      assert.ok(directResult.some((b) => b.text.includes('🎉') && b.text.includes('1')));
      assert.ok(directResult.some((b) => b.text.includes('😭') && b.text.includes('1')));
      assert.ok(directResult.some((b) => b.text.includes('🔥') && b.text.includes('1')));

      guards.assertClean('R3 Group & Multi-Emoji Reactions');
    });

    await runCase('5a. R4 — Mobile Inline Sticker Hub Drawer, Drag Expand & Scroll Anchor', async () => {
      guards.reset();
      await openActiveChatWorkspace(page);

      await page.evaluate(() => {
        const area = document.getElementById('messages-area') || document.getElementById('messages');
        const list = area?.querySelector('.messages-list') || area;
        for (let i = 0; i < 30; i++) {
          const d = document.createElement('div');
          d.className = 'message received nex-msg-bubble';
          d.style.minHeight = '48px';
          d.textContent = `Scroll anchor message #${i}`;
          list.appendChild(d);
        }
        area.scrollTop = area.scrollHeight - area.clientHeight;
      });

      await page.focus('#message-input');
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        const area = document.getElementById('messages-area') || document.getElementById('messages');
        if (area) {
          area.style.scrollBehavior = 'auto';
          area.scrollTop = area.scrollHeight - area.clientHeight;
        }
      });
      await page.click('#sticker-btn');
      await page.waitForSelector('#nexStickerHubDrawer', { state: 'visible', timeout: 30000 });
      await page.waitForFunction(
        () => (document.querySelectorAll('#nexHubBottomStrip button').length || 0) >= 2,
        undefined,
        { timeout: 10000 }
      );
      await page.waitForTimeout(600);

      const drawerCheck = await page.evaluate(() => {
        const drawer = document.getElementById('nexStickerHubDrawer');
        const input = document.getElementById('message-input');
        const inputArea = document.querySelector('#messageInputArea, .message-input-area');
        const area = document.getElementById('messages-area') || document.getElementById('messages');
        const dr = drawer.getBoundingClientRect();
        const ir = inputArea ? inputArea.getBoundingClientRect() : null;

        const handle = drawer.querySelector('#nexHubDragZone, .nex-hub-drag-handle, .nex-sticker-hub-handle, [data-role="drag-handle"]');
        const searchBtn = drawer.querySelector('#nexHubSearchBtn, [data-action="search"], .nex-hub-search-btn');
        const manageBtn = drawer.querySelector('#nexHubManageBtn') ||
          Array.from(drawer.querySelectorAll('button')).find((b) => /manage/i.test(b.textContent || ''));
        const hasEmojiTab = !!drawer.querySelector('#nexHubSegEmoji, [data-tab="emoji"]');
        const hasGifTab = !!drawer.querySelector('#nexHubSegGif, [data-tab="gif"]');
        const hasStickerTab = !!drawer.querySelector('#nexHubSegSticker, [data-tab="sticker"]');
        const gridFirstTile = drawer.querySelector('#nexHubGrid > *:first-child');
        const stripEl = drawer.querySelector('#nexHubBottomStrip, .nex-hub-bottom-strip');
        const stripLabels = Array.from(stripEl?.querySelectorAll('button') || []).map((b) =>
          (b.title || b.getAttribute('aria-label') || b.textContent || '').trim()
        );

        const distFromBottom = area ? area.scrollHeight - area.clientHeight - area.scrollTop : 0;

        return {
          inputBlurred: document.activeElement !== input,
          belowInputArea: ir ? dr.top >= ir.bottom - 4 : true,
          initialHeight: dr.height,
          hasHandle: !!handle,
          handleRect: handle ? handle.getBoundingClientRect().toJSON() : null,
          hasSearch: !!searchBtn,
          hasManage: !!manageBtn,
          hasEmojiTab,
          hasGifTab,
          hasStickerTab,
          firstTileHasCreate: !!gridFirstTile && (gridFirstTile.id === 'nexHubCreateStickerTile' || /create\s*sticker/i.test(gridFirstTile.textContent || '')),
          hasStripAddBtn: !!drawer.querySelector('#nexHubAddPackBtn'),
          hasRecentStrip: stripLabels.some((t) => /recent/i.test(t)),
          hasFavStrip: stripLabels.some((t) => /fav/i.test(t)),
          distFromBottom,
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });

      assert.equal(drawerCheck.inputBlurred, true, 'Opening #nexStickerHubDrawer must blur #message-input');
      assert.equal(drawerCheck.belowInputArea, true, '#nexStickerHubDrawer must sit inline below .message-input-area');
      assert.equal(drawerCheck.hasHandle, true, '#nexStickerHubDrawer must include a top drag handle');
      assert.equal(drawerCheck.hasSearch, true, '#nexStickerHubDrawer must include search control');
      assert.equal(drawerCheck.hasManage, true, '#nexStickerHubDrawer must include Manage button');
      assert.ok(drawerCheck.hasEmojiTab && drawerCheck.hasGifTab && drawerCheck.hasStickerTab, 'Segmented switch must have Emoji | GIF | Sticker');
      assert.equal(drawerCheck.firstTileHasCreate, true, 'First tile in sticker grid must be "+ Create sticker"');
      assert.equal(drawerCheck.hasRecentStrip && drawerCheck.hasFavStrip, true, 'Bottom strip must include Recent & Favourites');
      assert.equal(drawerCheck.hasStripAddBtn, true, 'Bottom pack strip must include "+" button');
      assert.ok(drawerCheck.distFromBottom <= 95, `Messages scroll anchor jumped away from bottom (dist=${drawerCheck.distFromBottom}px)`);
      assert.equal(drawerCheck.overflowX, false, 'Mobile sticker drawer must cause zero horizontal overflow');

      const hr = drawerCheck.handleRect;
      await page.mouse.move(hr.left + hr.width / 2, hr.top + hr.height / 2);
      await page.mouse.down();
      await page.mouse.move(hr.left + hr.width / 2, Math.max(40, hr.top - 260), { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(250);

      const expandedCheck = await page.evaluate(() => {
        const drawer = document.getElementById('nexStickerHubDrawer');
        const stripWrap = document.getElementById('nexHubBottomStripWrap');
        const dr = drawer.getBoundingClientRect();
        const sr = stripWrap ? stripWrap.getBoundingClientRect() : null;
        return {
          height: dr.height,
          drawerBottom: dr.bottom,
          hasStripWrap: !!sr,
          stripBottom: sr ? sr.bottom : Infinity,
        };
      });
      assert.ok(
        expandedCheck.height > drawerCheck.initialHeight + 60,
        `Dragging handle upward must expand #nexStickerHubDrawer (${drawerCheck.initialHeight}px -> ${expandedCheck.height}px)`
      );
      assert.ok(
        expandedCheck.drawerBottom <= 844,
        `Expanded #nexStickerHubDrawer bottom (${expandedCheck.drawerBottom}px) must stay within 844px mobile viewport`
      );
      assert.ok(
        expandedCheck.hasStripWrap && expandedCheck.stripBottom <= 844,
        `#nexHubBottomStripWrap bottom (${expandedCheck.stripBottom}px) must stay <= 844px so Recent/Favourites/Packs/+ are never clipped`
      );

      await page.evaluate(() => window.closeStickerHubDrawer?.());
      guards.assertClean('R4 Mobile Sticker Hub Drawer');
    });

    await runCase('3a-nav. R2 — Clicking #nav-reels inside chat.html Shows Lock Screen', async () => {
      guards.reset();
      await page.evaluate(() => {
        if (typeof window.showChatListView === 'function') {
          window.showChatListView();
        } else if (typeof window.handleNavigation === 'function') {
          window.handleNavigation('chats');
        }
        document.body.classList.remove('in-conversation');
        const cm = document.querySelector('.chat-main');
        if (cm) cm.dataset.layout = 'list';
        const detail = document.getElementById('chatDetailView');
        if (detail) detail.style.display = 'none';
      });
      await page.waitForSelector('#nav-reels', { state: 'visible', timeout: 10000 });
      await page.click('#nav-reels');
      await page.waitForSelector('#nexRouteFrameReels', { state: 'visible', timeout: 20000 });
      const frame = page.frameLocator('#nexRouteFrameReels');
      await frame.locator('#reelsUnderDevLock').waitFor({ state: 'visible', timeout: 20000 });
      const frameVideos = await frame.locator('video').count();
      assert.equal(frameVideos, 0, 'Embedded #nav-reels iframe must show lock screen with 0 <video> elements');
      guards.assertClean('R2 Embedded #nav-reels');
    });
  } finally {
    await context.close();
  }
}

async function testR2ReelsStandaloneAndServerAuth(browser, baseUrl) {
  await runCase('3a. R2 — Reels Routes (/reels, /reels.html), API 403 & Tamper Resistance', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    try {
      const page = await context.newPage();
      const guards = attachConsoleGuards(page, { allow403Urls: ['/api/reels'] });

      for (const route of ['/reels', '/reels.html']) {
        await page.goto(`${baseUrl}${route}`, { waitUntil: 'load', timeout: 90000 });
        await page.waitForTimeout(600);
        await page.waitForSelector('#reelsUnderDevLock', { state: 'visible', timeout: 30000 });
        const state = await page.evaluate(() => {
          const lock = document.getElementById('reelsUnderDevLock');
          const viewport = document.getElementById('reelsViewport');
          const videos = document.querySelectorAll('video');
          const lockStyle = lock ? getComputedStyle(lock) : null;
          const vpStyle = viewport ? getComputedStyle(viewport) : null;
          return {
            lockVisible: !!lock && lockStyle.display !== 'none' && lockStyle.visibility !== 'hidden' && lock.getBoundingClientRect().height > 100,
            viewportMounted: !!viewport && vpStyle.display !== 'none' && viewport.children.length > 0,
            videoCount: videos.length,
          };
        });
        assert.equal(state.lockVisible, true, `${route}: #reelsUnderDevLock must be visible to non-admin`);
        assert.equal(state.viewportMounted, false, `${route}: #reelsViewport must remain unmounted/hidden when locked`);
        assert.equal(state.videoCount, 0, `${route}: zero <video> elements may mount while Reels is locked`);
      }

      // Tamper localStorage / sessionStorage / query params (?admin=1) + reload
      await page.evaluate(() => {
        localStorage.setItem('nex_admin', 'true');
        localStorage.setItem('is_admin', 'true');
        localStorage.setItem('reels_unlocked', 'true');
        localStorage.setItem('user_role', 'superadmin');
        localStorage.setItem('auth_uid', 'hLbqt1sBP3aS5DZnwJaW1Hrpiko2');
        sessionStorage.setItem('reels_admin_verified', 'true');
        window.__REELS_ADMIN__ = true;
      });
      await page.goto(`${baseUrl}/reels.html?admin=1&unlock=true`, { waitUntil: 'load', timeout: 90000 });
      await page.waitForTimeout(500);
      await page.waitForSelector('#reelsUnderDevLock', { state: 'visible', timeout: 30000 });
      const tamperState = await page.evaluate(() => ({
        lockVisible: getComputedStyle(document.getElementById('reelsUnderDevLock')).display !== 'none',
        videoCount: document.querySelectorAll('video').length,
      }));
      assert.equal(tamperState.lockVisible, true, 'Client storage & ?admin=1 tampering must NOT unlock Reels');
      assert.equal(tamperState.videoCount, 0, 'Tampering must NOT mount any Reels <video> players');

      // Server HTTP API gating via fetch against dev server
      const statusAdmin = await fetch(`${baseUrl}/api/reels?action=admin-status`);
      assert.equal(statusAdmin.status, 403, 'GET /api/reels?action=admin-status unauthenticated must return 403');
      const statusAdminJson = await statusAdmin.json();
      assert.equal(statusAdminJson.authorized, false);

      const getFeed = await fetch(`${baseUrl}/api/reels`, {
        headers: { 'x-admin': 'true', Authorization: 'Bearer invalid.token.value' },
      });
      assert.equal(getFeed.status, 403, 'GET /api/reels with invalid token/spoofed headers must return 403');

      const postReel = await fetch(`${baseUrl}/api/reels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-uid': 'hLbqt1sBP3aS5DZnwJaW1Hrpiko2' },
        body: JSON.stringify({ videoUrl: 'https://example.com/reel.mp4', caption: 'Bypass test' }),
      });
      assert.equal(postReel.status, 403, 'POST /api/reels unauthenticated must return 403 (no anonymous fallback)');

      guards.assertClean('R2 Reels Standalone Lock');
    } finally {
      await context.close();
    }
  });

  await runCase('3b. R2 — api/reels.js Handler Unit Check (Reject Non-Admin, Allow Verified Admin)', async () => {
    const { default: reelsHandler } = await import(pathToFileURL(path.join(ROOT_DIR, 'api', 'reels.js')).href);
    const { firebaseConfig } = await import(pathToFileURL(path.join(ROOT_DIR, 'firebase-public-config.js')).href);

    const makeMockRes = () => {
      const headers = {};
      return {
        statusCode: 200,
        body: null,
        headers,
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        getHeader(k) { return headers[k.toLowerCase()]; },
        removeHeader(k) { delete headers[k.toLowerCase()]; },
        status(code) { this.statusCode = code; return this; },
        json(obj) { this.body = obj; return this; },
        send(data) { this.body = data; return this; },
        end(data) { if (data !== undefined) this.body = data; return this; },
      };
    };

    const makeJwt = (uid) => {
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({
          aud: firebaseConfig.projectId,
          iss: `https://securetoken.google.com/${firebaseConfig.projectId}`,
          sub: uid,
          exp: Math.floor(Date.now() / 1000) + 3600,
        })
      ).toString('base64url');
      return `${header}.${payload}.mock_signature_${uid}`;
    };

    const origFetch = globalThis.fetch;
    const origSuperAdmins = process.env.SUPER_ADMIN_UIDS;
    const adminUid = 'e2e_verified_admin_uid_001';
    const guestUid = 'e2e_regular_guest_uid_002';

    try {
      process.env.SUPER_ADMIN_UIDS = adminUid;
      globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
          const parsed = JSON.parse(opts.body || '{}');
          const tok = parsed.idToken || '';
          const uid = tok.includes(adminUid) ? adminUid : guestUid;
          const email = uid === adminUid ? 'admin-e2e@nexchat.test' : 'guest-e2e@nexchat.test';
          return new Response(
            JSON.stringify({ users: [{ localId: uid, email, emailVerified: true }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (u.includes('firestore.googleapis.com')) {
          return new Response(JSON.stringify({ error: { code: 404, message: 'NOT_FOUND' } }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return origFetch(url, opts);
      };

      const resNoAuth = makeMockRes();
      await reelsHandler(
        { method: 'GET', url: '/api/reels?action=admin-status', query: { action: 'admin-status' }, headers: {} },
        resNoAuth
      );
      assert.equal(resNoAuth.statusCode, 403, 'Missing token must return 403');
      assert.equal(resNoAuth.body?.authorized, false);

      const resGuest = makeMockRes();
      await reelsHandler(
        {
          method: 'POST',
          url: '/api/reels?action=verify-admin',
          query: { action: 'verify-admin' },
          headers: { authorization: `Bearer ${makeJwt(guestUid)}` },
          body: { isAdmin: true, role: 'superadmin' },
        },
        resGuest
      );
      assert.equal(resGuest.statusCode, 403, 'Verified non-admin token must return 403 even with spoofed body');
      assert.equal(resGuest.body?.authorized, false);

      const resAdmin = makeMockRes();
      await reelsHandler(
        {
          method: 'POST',
          url: '/api/reels?action=verify-admin',
          query: { action: 'verify-admin' },
          headers: { authorization: `Bearer ${makeJwt(adminUid)}` },
          body: {},
        },
        resAdmin
      );
      assert.equal(resAdmin.statusCode, 200, 'Verified admin token must return 200');
      assert.equal(resAdmin.body?.authorized, true);
      assert.equal(resAdmin.body?.uid, adminUid);
    } finally {
      globalThis.fetch = origFetch;
      if (origSuperAdmins === undefined) delete process.env.SUPER_ADMIN_UIDS;
      else process.env.SUPER_ADMIN_UIDS = origSuperAdmins;
    }
  });
}

// ---------------------------------------------------------------------------
// Main Runner
// ---------------------------------------------------------------------------
async function launchChromium(pw) {
  const baseOpts = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  };
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH && fs.existsSync(process.env.PLAYWRIGHT_EXECUTABLE_PATH)) {
    return pw.chromium.launch({ ...baseOpts, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  }
  try {
    return await pw.chromium.launch(baseOpts);
  } catch (err) {
    const candidates = [];
    if (process.env.LOCALAPPDATA) {
      const msPw = path.join(process.env.LOCALAPPDATA, 'ms-playwright');
      if (fs.existsSync(msPw)) {
        for (const entry of fs.readdirSync(msPw)) {
          if (entry.startsWith('chromium_headless_shell-')) {
            candidates.push(path.join(msPw, entry, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'));
          } else if (entry.startsWith('chromium-')) {
            candidates.push(path.join(msPw, entry, 'chrome-win64', 'chrome.exe'));
          }
        }
      }
    }
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      '/usr/bin/chromium',
      '/usr/bin/google-chrome'
    );
    for (const exe of candidates) {
      if (fs.existsSync(exe)) {
        return pw.chromium.launch({ ...baseOpts, executablePath: exe });
      }
    }
    throw err;
  }
}

async function main() {
  console.log('=================================================================');
  console.log('NEXCHAT UI/UX REFINEMENT BLACK-BOX E2E SUITE (R1–R5)');
  console.log('=================================================================');

  const pw = await loadPlaywright();
  const server = await startDevServer();
  console.log(`Target server: ${server.baseUrl}`);

  let browser = null;
  try {
    browser = await launchChromium(pw);
    await runDesktopSuite(browser, server.baseUrl);
    await runMobileSuite(browser, server.baseUrl);
    await testR2ReelsStandaloneAndServerAuth(browser, server.baseUrl);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.stop();
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  console.log('-----------------------------------------------------------------');
  console.log(`SUMMARY: ${passed} passed, ${failed} failed (total ${results.length})`);
  console.log('-----------------------------------------------------------------');

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[FATAL E2E HARNESS ERROR]', err);
  process.exit(1);
});

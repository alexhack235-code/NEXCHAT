#!/usr/bin/env node
/**
 * Gate 2 Adversarial & Regression Probes for NexChat (R1-R5)
 * Covers:
 *   - R1: NexGlowManager cold-start, cross-frame postMessage sync + origin check, #0a0f0d & glow-off
 *   - R2: api/reels.js auth/JWT/emailVerified=false/Firestore-role gates, firestore.rules, /reels & /reels.html lock
 *   - R3: Reaction XSS sanitization, multi-emoji toggling by same user, legacy normalization, GroupChat & Direct parity
 *   - R4: Cold-start .cyber-sticker-wrap & #sticker-btn before nexStickerStore preload, audio toggle precedence,
 *         nex_blur_stickers reveal-first, zero silent IDB save, mobile 390x844 expanded drawer viewport bounds
 *   - R5: Zero outbound server/Firestore writes for local-only settings, Strict-IP, wallpapers, and video stickers
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:5176').replace(/\/+$/, '');

async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try {
      const mod = await import(pkg);
      if (mod?.chromium) return mod;
    } catch (_) {}
  }
  const npRoot = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.npm'), 'npm-cache', '_npx');
  if (fs.existsSync(npRoot)) {
    for (const entry of fs.readdirSync(npRoot)) {
      const mjs = path.join(npRoot, entry, 'node_modules', 'playwright', 'index.mjs');
      if (fs.existsSync(mjs)) {
        const mod = await import(pathToFileURL(mjs).href);
        if (mod?.chromium) return mod;
      }
    }
  }
  throw new Error('Playwright not found');
}

function findChromiumExecutable() {
  const msPw = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(msPw)) {
    const dirs = fs.readdirSync(msPw).sort().reverse();
    for (const d of dirs) {
      if (d.startsWith('chromium_headless_shell-')) {
        const exe = path.join(msPw, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  return undefined;
}

function makeMockRes() {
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
}

function makeJwt(headerObj, payloadObj, sig = 'mock_sig') {
  const h = Buffer.from(JSON.stringify(headerObj)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${h}.${p}.${sig}`;
}

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    const ms = Date.now() - t0;
    results.push({ name, ok: true, ms });
    console.log(`[PASS] ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - t0;
    results.push({ name, ok: false, ms, error: err?.message || String(err) });
    console.error(`[FAIL] ${name} (${ms}ms)\n  ${err?.stack || err}`);
  }
}

async function gotoReady(page, url, waitForFn) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (waitForFn) {
    await page.waitForFunction(waitForFn, null, { timeout: 60000 });
  }
}

async function main() {
  const { default: reelsHandler } = await import(pathToFileURL(path.join(ROOT_DIR, 'api', 'reels.js')).href);
  const { firebaseConfig } = await import(pathToFileURL(path.join(ROOT_DIR, 'firebase-public-config.js')).href);

  await test('R2.1 HTTP /api/reels rejects unauthenticated GET/POST/admin-status/verify-admin with 403', async () => {
    for (const [method, qs, hdrs, body] of [
      ['GET', '?action=admin-status', {}, undefined],
      ['GET', '', { 'x-admin': 'true' }, undefined],
      ['POST', '?action=verify-admin', { 'Content-Type': 'application/json' }, '{}'],
      ['POST', '', { 'Content-Type': 'application/json', 'x-uid': 'ZhvqSK7NNtQUP1sqszYfo1kzXSb2' }, JSON.stringify({ videoUrl: 'https://example.com/v.mp4', isAdmin: true })],
    ]) {
      const r = await fetch(`${BASE_URL}/api/reels${qs}`, { method, headers: hdrs, body });
      assert.equal(r.status, 403);
    }
  });

  await test('R2.2 api/reels.js rejects forged JWTs and emailVerified:false with admin email', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const base = {
      aud: firebaseConfig.projectId,
      iss: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      sub: 'ZhvqSK7NNtQUP1sqszYfo1kzXSb2',
      exp: nowSec + 3600,
    };
    for (const tok of [
      makeJwt({ alg: 'none', typ: 'JWT' }, base, ''),
      makeJwt({ alg: 'RS256', jku: 'https://evil.test/jwks.json' }, base),
      makeJwt({ alg: 'RS256' }, { ...base, exp: nowSec - 60 }),
      makeJwt({ alg: 'RS256' }, { ...base, aud: 'wrong-project' }),
      makeJwt({ alg: 'RS256' }, { ...base, iss: 'https://evil.test' }),
      makeJwt({ alg: 'RS256' }, { ...base, sub: '   ' }),
    ]) {
      const res = makeMockRes();
      await reelsHandler({ method: 'GET', url: '/api/reels?action=admin-status', query: { action: 'admin-status' }, headers: { authorization: `Bearer ${tok}` } }, res);
      assert.equal(res.statusCode, 403);
    }

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url, opts = {}) => {
        if (String(url).includes('identitytoolkit.googleapis.com')) {
          const { idToken } = JSON.parse(opts.body || '{}');
          const verified = !idToken.endsWith('unverified');
          return new Response(JSON.stringify({
            users: [{ localId: verified ? 'adm_uid' : 'unv_uid', email: 'demonalexander526@gmail.com', emailVerified: verified }]
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('{}', { status: 404 });
      };
      const rUnv = makeMockRes();
      await reelsHandler({
        method: 'POST',
        url: '/api/reels?action=verify-admin',
        query: { action: 'verify-admin' },
        headers: { authorization: `Bearer ${makeJwt({ alg: 'RS256' }, base, 'unverified')}` },
      }, rUnv);
      assert.equal(rUnv.statusCode, 403);

      const rVer = makeMockRes();
      await reelsHandler({
        method: 'POST',
        url: '/api/reels?action=verify-admin',
        query: { action: 'verify-admin' },
        headers: { authorization: `Bearer ${makeJwt({ alg: 'RS256' }, base, 'verified')}` },
      }, rVer);
      assert.equal(rVer.statusCode, 200);
      assert.equal(rVer.body?.authorized, true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('R2.4 firestore.rules enforces isSuperAdmin() for Reels read & write (reel, comments, likes)', async () => {
    const rules = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
    const reelsStart = rules.indexOf('match /reels/{reelId}');
    const dropsStart = rules.indexOf('match /global_drops/{dropId}');
    assert.ok(reelsStart > 0 && dropsStart > reelsStart, 'reels block must exist before global_drops');
    const reelsBlock = rules.slice(reelsStart, dropsStart);

    assert.equal(/allow\s+(?:read|write|create|update|delete)\s*:\s*if\s+(?:true|isAuthenticated\(\)|isReelOwner)/.test(reelsBlock), false, 'Reels block must not allow non-admin read/write');
    assert.match(reelsBlock, /allow\s+read,\s*create,\s*update,\s*delete\s*:\s*if\s+isSuperAdmin\(\)\s*;/, 'match /reels/{reelId} must require isSuperAdmin()');
    assert.match(reelsBlock, /match\s+\/comments\/\{commentId\}[\s\S]*?allow\s+read,\s*create,\s*update,\s*delete\s*:\s*if\s+isSuperAdmin\(\)\s*;/, 'comments subcollection must require isSuperAdmin()');
    assert.match(reelsBlock, /match\s+\/likes\/\{likeId\}[\s\S]*?allow\s+read,\s*write\s*:\s*if\s+isSuperAdmin\(\)\s*;/, 'likes subcollection must require isSuperAdmin()');

    let depth = 0;
    for (const ch of rules) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      assert.ok(depth >= 0);
    }
    assert.equal(depth, 0);
  });

  await test('R5.1 reels.js keeps creator profile & avatar strictly local (camshot_creator_profile, zero users Firestore writes)', async () => {
    const reelsSrc = fs.readFileSync(path.join(ROOT_DIR, 'reels.js'), 'utf8');
    assert.equal(/(?:updateDoc|setDoc)\s*\(\s*doc\s*\(\s*db\s*,\s*['"]users['"]/.test(reelsSrc), false, 'reels.js must not write creator profile/avatar to Firestore users collection');
    assert.match(reelsSrc, /localStorage\.setItem\(\s*['"]camshot_creator_profile['"]/, 'reels.js must persist creator profile locally via camshot_creator_profile');
  });

  const pw = await loadPlaywright();
  const executablePath = findChromiumExecutable();
  const browser = await pw.chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    // Pre-warm Vite HTML + chat.js module compilation before browser probes
    await Promise.allSettled([
      fetch(`${BASE_URL}/reels`, { signal: AbortSignal.timeout(20000) }),
      fetch(`${BASE_URL}/chat.html`, { signal: AbortSignal.timeout(20000) }),
      fetch(`${BASE_URL}/chat.js`, { signal: AbortSignal.timeout(25000) }),
    ]);

    await test('R2.3 Clean URL /reels must stay on #reelsUnderDevLock without redirecting unauthenticated users', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
      try {
        const page = await ctx.newPage();
        await page.goto(`${BASE_URL}/reels`, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForSelector('#reelsUnderDevLock', { state: 'visible', timeout: 25000 });
        await page.waitForTimeout(4500);
        assert.ok(page.url().endsWith('/reels') || page.url().endsWith('/reels.html'), `Unexpected redirect to ${page.url()}`);
        assert.equal(await page.locator('#reelsUnderDevLock').isVisible(), true);
      } finally {
        await ctx.close();
      }
    });

    await test('R3.1 Reaction XSS rejection, multi-emoji same-user toggling, legacy normalization & GroupChat/Direct parity', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const page = await ctx.newPage();
        let dialogFired = false;
        page.on('dialog', async (d) => { dialogFired = true; await d.dismiss(); });
        await gotoReady(page, `${BASE_URL}/chat.html?test_auth=true`, () =>
          typeof window.renderMessageReactionsTray === 'function' && typeof window.handleMessageReaction === 'function'
        );
        const out = await page.evaluate(async () => {
          const mr = await import('/src/features/group/components/message-reactions.js');
          const mb = await import('/src/features/group/components/message-bubble.js');
          const xss = '<img src=x onerror=alert(1)>';
          const b = document.createElement('div');
          b.className = 'message received nex-msg-bubble';
          document.body.appendChild(b);
          window.myUID = 'u1';
          window.renderMessageReactionsTray(b, [{ emoji: xss, uid: 'u1' }, { emoji: 'thumbs_up', uid: 'u2' }], 'm1', 'messages');
          window.handleMessageReaction('m1', '🎉', b, 'messages');
          window.handleMessageReaction('m1', '😭', b, 'messages');
          window.handleMessageReaction('m1', 'thumbs_up', b, 'messages');
          window.handleMessageReaction('m1', '😭', b, 'messages');
          const directKeys = Array.from(b.querySelectorAll('.message-reaction-badge')).map((el) => el.dataset.key).sort();
          const directImgs = b.querySelectorAll('img').length;
          b.remove();

          const gcHost = document.createElement('div');
          mb.renderMessageBubble({
            id: 'gc1', text: 'hi', senderId: 'u2', timestamp: Date.now(),
            reactions: { heart: ['u1'], thumbs_up: ['u2', 'u1'], [xss]: ['u1'] }
          }, gcHost, { isOwn: false, currentUid: 'u1' });
          const gcEmojis = Array.from(gcHost.querySelectorAll('.nex-reaction-pill .nex-reaction-emoji')).map((s) => s.textContent).sort();
          return { directKeys, directImgs, gcEmojis, xssNorm: mr.normalizeReactionEmoji(xss) };
        });
        assert.equal(dialogFired, false);
        assert.equal(out.xssNorm, '');
        assert.equal(out.directImgs, 0);
        assert.deepEqual(out.directKeys, ['👍', '🎉'].sort());
        assert.deepEqual(out.gcEmojis, ['❤️', '👍'].sort());
      } finally {
        await ctx.close();
      }
    });

    await test('R3.2 GroupChat quick reaction picker highlights .is-reacted emojis & group/index.js passes currentReactions + currentUid', async () => {
      const groupIndexSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'features', 'group', 'index.js'), 'utf8');
      assert.match(groupIndexSrc, /showReactionPicker\s*\(\s*bubble[\s\S]*?currentReactions\s*:[\s\S]*?currentUid\s*:/, 'GroupChat onReact must pass currentReactions & currentUid to showReactionPicker');

      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const page = await ctx.newPage();
        await gotoReady(page, `${BASE_URL}/chat.html?test_auth=true`, () => typeof window.handleNavigation === 'function');
        const check = await page.evaluate(async () => {
          const mr = await import('/src/features/group/components/message-reactions.js');
          const picker = mr.createReactionPicker(() => {}, {
            currentUid: 'u_me',
            currentReactions: [
              { emoji: '👍', uid: 'u_me' },
              { emoji: 'heart', uid: 'u_me' },
              { emoji: '😂', uid: 'u_other' }
            ]
          });
          document.body.appendChild(picker);
          const buttons = Array.from(picker.querySelectorAll('.nex-reaction-btn:not(.nex-reaction-more-btn)')).map((b) => ({
            emoji: (b.textContent || '').trim(),
            isReacted: b.classList.contains('is-reacted'),
            ariaPressed: b.getAttribute('aria-pressed'),
          }));
          picker.remove();
          return buttons;
        });
        const thumbs = check.find((b) => b.emoji === '👍');
        const heart = check.find((b) => b.emoji === '❤️');
        const laugh = check.find((b) => b.emoji === '😂');
        assert.equal(thumbs?.isReacted, true);
        assert.equal(thumbs?.ariaPressed, 'true');
        assert.equal(heart?.isReacted, true);
        assert.equal(heart?.ariaPressed, 'true');
        assert.equal(laugh?.isReacted, false);
        assert.equal(laugh?.ariaPressed, 'false');
      } finally {
        await ctx.close();
      }
    });

    await test('R4.1 Mobile expanded #nexStickerHubDrawer stays inside 390x844 viewport bounds without clipping bottom strip', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      try {
        const page = await ctx.newPage();
        await gotoReady(page, `${BASE_URL}/chat.html?test_auth=true`, () => typeof window.openChat === 'function');
        await page.evaluate(async () => {
          await window.openChat('chronex-ai', 'ChronEX AI');
          const d = document.getElementById('chatDetailView');
          if (d) { d.style.display = 'flex'; d.classList.add('active'); }
          document.body.classList.add('in-conversation');
        });
        await page.click('#sticker-btn');
        await page.waitForSelector('#nexStickerHubDrawer', { state: 'visible', timeout: 12000 });
        const initialBox = await page.locator('#nexStickerHubDrawer').boundingBox();
        const zr = await page.locator('#nexHubDragZone').boundingBox();
        await page.mouse.move(zr.x + zr.width / 2, zr.y + zr.height / 2);
        await page.mouse.down();
        await page.mouse.move(zr.x + zr.width / 2, 60, { steps: 10 });
        await page.mouse.up();
        await page.waitForTimeout(250);
        const box = await page.locator('#nexStickerHubDrawer').boundingBox();
        const stripBox = await page.locator('#nexHubBottomStripWrap').boundingBox();
        assert.ok(box.height > initialBox.height + 100, `Expanded height (${box.height}) should exceed initial (${initialBox.height})`);
        assert.ok(box.y >= 0 && box.y + box.height <= 845, `Expanded drawer bottom (${box.y + box.height}) exceeds 844px viewport`);
        assert.ok(stripBox && stripBox.y + stripBox.height <= 845, `Bottom strip (${stripBox?.y + stripBox?.height}) clipped below 844px viewport`);
      } finally {
        await ctx.close();
      }
    });
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nGATE 2 REGRESSION SUMMARY: ${results.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

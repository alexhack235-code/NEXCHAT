#!/usr/bin/env node
/**
 * AstroShift: Beyond Earth — Automated Black-Box E2E Gameplay Verification (M7)
 *
 * Verifies R1 (3D Assets & Console), R2 (Neutron Implosion, AI Warning, Solar Harvest & Shield Loop),
 * R2+ (All 6 Dynamic Space Disasters & Events), R3 (8 Worlds, Star Systems & Planet Takeover),
 * and R4 (#modal-settings, Realism Shaders, Camera & 6-DOF Flight).
 *
 * Usage:
 *   node tests/astroshift/verify_gameplay.mjs
 */

import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.mjs': 'application/javascript; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(cond, message) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`No Chrome executable found. Checked: ${candidates.join(', ')}`);
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      let reqPath = '/';
      try {
        reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      } catch {
        reqPath = (req.url || '/').split('?')[0];
      }
      if (reqPath === '/' || reqPath === '') reqPath = '/dom.html';
      const safeRel = reqPath.replace(/^\/+/, '');
      const filePath = path.resolve(rootDir, safeRel);
      if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': stats.size,
          'Cache-Control': 'no-cache'
        });
        fs.createReadStream(filePath).pipe(res);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (ev) => reject(ev.error || new Error('WebSocket error')), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of set) {
            try { fn(msg.params || {}); } catch {}
          }
        }
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res.result ? res.result.value : undefined;
  }
  async close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close();
  }
}

async function waitForCdpTarget(cdpPort, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {}
    await sleep(120);
  }
  throw new Error('Timed out waiting for Chrome CDP target');
}

function keyMeta(code) {
  const map = {
    KeyB: { key: 'b', vk: 66 }, KeyW: { key: 'w', vk: 87 }, KeyS: { key: 's', vk: 83 },
    KeyA: { key: 'a', vk: 65 }, KeyD: { key: 'd', vk: 68 }, KeyQ: { key: 'q', vk: 81 },
    KeyE: { key: 'e', vk: 69 }, KeyG: { key: 'g', vk: 71 }, KeyH: { key: 'h', vk: 72 },
    KeyX: { key: 'x', vk: 88 }, KeyT: { key: 't', vk: 84 }, KeyP: { key: 'p', vk: 80 },
    ShiftLeft: { key: 'Shift', vk: 16 }, Space: { key: ' ', vk: 32 }
  };
  return map[code] || { key: code, vk: 0 };
}

async function pressKey(cdp, code, holdMs = 80) {
  const m = keyMeta(code);
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', code, key: m.key, windowsVirtualKeyCode: m.vk, nativeVirtualKeyCode: m.vk
  });
  await sleep(holdMs);
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', code, key: m.key, windowsVirtualKeyCode: m.vk, nativeVirtualKeyCode: m.vk
  });
}

async function waitFrames(cdp, n = 2) {
  await cdp.evaluate(`new Promise((r) => { let c=${n}; function f(){ if(--c<=0) r(true); else requestAnimationFrame(f); } requestAnimationFrame(f); })`, true);
}

async function advanceSimUntil(cdp, maxSimSeconds, checkExpr) {
  const res = await cdp.evaluate(`(() => {
    const steps = Math.ceil(${maxSimSeconds} / 0.05);
    let stamp = performance.now() + 1000;
    for (let i = 0; i < steps; i++) {
      stamp += 50;
      window.AstroShift.tick(0.05, stamp);
      const hit = (${checkExpr});
      if (hit) return { matched: true, val: hit, steps: i + 1 };
    }
    return { matched: false, val: (${checkExpr}), steps };
  })()`, false);
  return res;
}

async function main() {
  const chromeExe = findChromeExecutable();
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astroshift-vg-'));
  let serverObj = null;
  let chromeProc = null;
  let cdp = null;

  const consoleErrors = [];
  const pageErrors = [];
  const networkFailures = [];
  const httpErrors = [];
  const results = [];

  function pass(name, detail) {
    results.push({ name, status: 'PASS', detail });
    console.log(`[PASS] ${name}${detail ? ' — ' + detail : ''}`);
  }

  try {
    serverObj = await startStaticServer(WORKSPACE_ROOT);
    const url = `http://127.0.0.1:${serverObj.port}/dom.html?unlocked=1&autostart=1`;

    chromeProc = spawn(chromeExe, [
      '--headless=new',
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu-sandbox',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1440,900',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank'
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    const target = await waitForCdpTarget(cdpPort, 25000);
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
    });

    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        const text = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      pageErrors.push(d.exception?.description || d.text || 'Uncaught exception');
    });
    cdp.on('Log.entryAdded', (p) => {
      if (p.entry && p.entry.level === 'error') {
        consoleErrors.push(`[browser-log] ${p.entry.text}`);
      }
    });
    cdp.on('Network.loadingFailed', (p) => {
      networkFailures.push(`${p.type}: ${p.errorText}`);
    });
    cdp.on('Network.responseReceived', (p) => {
      if (p.response && p.response.status >= 400) {
        httpErrors.push(`${p.response.status} ${p.response.url}`);
      }
    });

    const loaded = new Promise((res) => cdp.on('Page.loadEventFired', res));
    await cdp.send('Page.navigate', { url });
    await Promise.race([loaded, sleep(30000)]);

    // Wait for engine & all 8 GLB assets
    const deadline = Date.now() + 75000;
    let bootState = null;
    let lastDiag = null;
    while (Date.now() < deadline) {
      const probe = await cdp.evaluate(`(() => {
        const init = typeof isEngineInitialized !== 'undefined' ? Boolean(isEngineInitialized) : false;
        const as = window.AstroShift ? window.AstroShift.assetsStatus : null;
        const ready = Boolean(init && as && as.ready);
        return {
          ready,
          init,
          readyState: document.readyState,
          loadedCount: as ? as.loaded : -1,
          totalCount: as ? as.total : -1,
          failed: as ? as.failed : [],
          touchActive: document.getElementById('mobile-touch-layer')?.classList.contains('active') ?? null,
          cameraFar: typeof camera !== 'undefined' && camera ? camera.far : 0,
          hasEnvMap: typeof scene !== 'undefined' && scene ? Boolean(scene.environment) : false,
          contextLost: typeof renderer !== 'undefined' && renderer ? renderer.getContext().isContextLost() : true
        };
      })()`, false);
      lastDiag = probe;
      if (probe && probe.ready) {
        bootState = await cdp.evaluate(`({
          assetsStatus: window.AstroShift.assetsStatus,
          touchActive: document.getElementById('mobile-touch-layer')?.classList.contains('active') ?? null,
          cameraFar: typeof camera !== 'undefined' && camera ? camera.far : 0,
          hasEnvMap: typeof scene !== 'undefined' && scene ? Boolean(scene.environment) : false,
          contextLost: typeof renderer !== 'undefined' && renderer ? renderer.getContext().isContextLost() : true
        })`, false);
        break;
      }
      await sleep(250);
    }
    assert(bootState, `Engine/assetsStatus.ready timeout. lastDiag=${JSON.stringify(lastDiag)} consoleErrors=${JSON.stringify(consoleErrors)} pageErrors=${JSON.stringify(pageErrors)}`);

    // ============================================================
    // R1: 3D ASSETS, WEBGL & BOOT CHECK
    // ============================================================
    const expectedModels = [
      'mothership_aegis', 'starfighter_vanguard', 'escort_corvette', 'enemy_interceptor',
      'space_station_relay', 'neutron_star_core', 'planet_orbital_pack', 'asteroid_pack'
    ];
    assert(bootState.assetsStatus.failed.length === 0, `Failed models: ${JSON.stringify(bootState.assetsStatus.failed)}`);
    assert(bootState.assetsStatus.loaded === 8, `Expected 8 loaded models, got ${bootState.assetsStatus.loaded}`);
    for (const key of expectedModels) {
      const m = bootState.assetsStatus.models[key];
      assert(m && m.meshCount > 0, `Model ${key} missing or meshCount === 0`);
      assert(m.source === 'glb', `Model ${key} expected source 'glb', got '${m?.source}'`);
    }
    assert(bootState.cameraFar >= 12000, `Expected camera.far >= 12000, got ${bootState.cameraFar}`);
    assert(bootState.hasEnvMap === true, 'Expected scene.environment PMREM envMap to be active');
    assert(bootState.contextLost === false, 'WebGL context lost');
    assert(bootState.touchActive === false, 'Mobile touch overlay leaked active on desktop');
    pass('R1 Assets & Boot', `8/8 GLBs loaded with meshes, camera.far=${bootState.cameraFar}, PMREM active`);

    // ============================================================
    // R2: NEUTRON IMPLOSION, AI WARNING, SOLAR HARVEST & #fill-shield
    // ============================================================
    // Disable auto space events temporarily during deterministic R2 tests
    await cdp.evaluate(`(() => {
      if (window.AstroShift.events) window.AstroShift.events.setAutoEnabled(false);
      warpToWorld('space');
    })()`, false);
    await waitFrames(cdp, 2);

    // Verify initial shield < 35 and setShield(10)
    const shieldDrainCheck = await cdp.evaluate(`(() => {
      window.AstroShift.debug.setShield(10);
      return {
        shield: window.AstroShift.hazard.getState().shield,
        fillWidth: document.getElementById('fill-shield').style.width,
        labelText: document.getElementById('label-shield').textContent
      };
    })()`, false);
    assert(shieldDrainCheck.shield === 10, `Expected shield=10, got ${shieldDrainCheck.shield}`);
    assert(shieldDrainCheck.fillWidth.startsWith('10'), `Expected #fill-shield ~10%, got ${shieldDrainCheck.fillWidth}`);

    // Trigger Implosion (4.5s warning)
    await cdp.evaluate(`window.AstroShift.debug.triggerImplosion({ warningSeconds: 4.5 })`, false);
    await waitFrames(cdp, 2);

    const warnCheck = await cdp.evaluate(`(() => {
      const banner = document.getElementById('ai-warning-banner');
      const title = document.getElementById('ai-warning-title')?.textContent || '';
      const text = document.getElementById('ai-warning-text')?.textContent || '';
      const comms = document.getElementById('ai-comms-panel')?.textContent || '';
      const badge = document.getElementById('neutron-timer-badge')?.textContent || '';
      return {
        bannerDisplay: banner ? getComputedStyle(banner).display : 'none',
        title, text, comms, badge
      };
    })()`, false);
    assert(warnCheck.bannerDisplay !== 'none', 'AI warning banner not visible during implosion warning');
    assert(/NEUTRON/i.test(warnCheck.title) && /SUN|SOLAR/i.test(warnCheck.text) && /SHIELD/i.test(warnCheck.text),
      `AI warning copy missing instructions: title="${warnCheck.title}" text="${warnCheck.text}"`);
    assert(/Neutron Star Implosion/i.test(warnCheck.comms), 'AI comms panel missing implosion warning');
    assert(/IMPLOSION T-/i.test(warnCheck.badge), `Timer badge unexpected: ${warnCheck.badge}`);

    // Harvest solar energy via KeyH + advance simulation + deterministic harvestTick
    await pressKey(cdp, 'KeyH', 80);
    await advanceSimUntil(cdp, 1.0, `false`);
    const harvestCheck = await cdp.evaluate(`(() => {
      const before = window.AstroShift.hazard.getState().shield;
      window.AstroShift.debug.harvestTick(45);
      const after = window.AstroShift.hazard.getState().shield;
      return {
        before,
        after,
        fillWidth: document.getElementById('fill-shield').style.width,
        labelText: document.getElementById('label-shield').textContent,
        isHarvesting: window.AstroShift.hazard.getState().isHarvesting
      };
    })()`, false);
    assert(harvestCheck.after > harvestCheck.before && harvestCheck.after >= 50,
      `Solar harvest did not charge shield properly: before=${harvestCheck.before}, after=${harvestCheck.after}`);
    assert(parseFloat(harvestCheck.fillWidth) >= 50, `#fill-shield width did not update: ${harvestCheck.fillWidth}`);

    // Activate shield with KeyG
    await pressKey(cdp, 'KeyG', 80);
    await waitFrames(cdp, 2);
    const shieldOn = await cdp.evaluate(`(() => ({
      active: window.AstroShift.hazard.getState().shieldActive,
      label: document.getElementById('label-shield').textContent,
      btnText: document.getElementById('btn-activate-shield').textContent
    }))()`, false);
    assert(shieldOn.active === true, 'KeyG failed to activate shield');
    assert(/ACTIVE/i.test(shieldOn.label) && /ON/i.test(shieldOn.btnText), 'Shield active UI state missing');

    // Advance simulation through countdown (4.5s) + detonation (2.5s) -> RESOLVED
    const survStep = await advanceSimUntil(cdp, 10.0, `(() => {
      const s = window.AstroShift.hazard.getState();
      return (s.phase === 'RESOLVED' || s.phase === 'DORMANT') ? s : null;
    })()`);
    const survivalState = survStep.val;
    assert(survivalState && survivalState.outcome === 'SURVIVED',
      `Expected SURVIVED outcome, got ${JSON.stringify(survivalState)}`);
    assert(survivalState.health > 0, `Expected health > 0 after shielded survival, got ${survivalState.health}`);
    pass('R2 Implosion Survival Loop', `Solar charged ${harvestCheck.after.toFixed(1)}%, KeyG shielded, survived with health=${survivalState.health}`);

    // Unshielded destruction + Phoenix Recovery test
    await cdp.evaluate(`(() => {
      if (window.AstroShift.hazard.getState().shieldActive) window.AstroShift.hazard.toggleShield();
      window.AstroShift.debug.setShield(10);
      window.AstroShift.debug.triggerImplosion({ warningSeconds: 2.0 });
    })()`, false);

    await advanceSimUntil(cdp, 6.0, `window.AstroShift.hazard.getState().phase === 'RESOLVED'`);
    const destroyState = await cdp.evaluate(`(() => ({
      hz: window.AstroShift.hazard.getState(),
      overlayDisplay: getComputedStyle(document.getElementById('ship-destroyed-overlay')).display,
      fillHealth: document.getElementById('fill-health').style.width
    }))()`, false);
    assert(destroyState.hz.outcome === 'DESTROYED', `Expected DESTROYED outcome, got ${JSON.stringify(destroyState.hz)}`);
    assert(destroyState.hz.health === 0, `Expected health === 0, got ${destroyState.hz.health}`);
    assert(destroyState.overlayDisplay === 'flex', `Expected #ship-destroyed-overlay flex, got ${destroyState.overlayDisplay}`);

    // Trigger Emergency Phoenix Recovery via button click
    const phoenixState = await cdp.evaluate(`(() => {
      document.getElementById('btn-phoenix-recover').click();
      return {
        hz: window.AstroShift.hazard.getState(),
        overlayDisplay: getComputedStyle(document.getElementById('ship-destroyed-overlay')).display
      };
    })()`, false);
    assert(phoenixState.hz.health === 100 && phoenixState.hz.shield === 25 && phoenixState.hz.phase === 'DORMANT',
      `Phoenix recovery failed: ${JSON.stringify(phoenixState.hz)}`);
    assert(phoenixState.overlayDisplay === 'none', 'Ship destroyed overlay stayed visible after Phoenix recovery');
    pass('R2 Unshielded Destruction & Phoenix Recovery', 'Destroyed at 10% unshielded, restored cleanly to 100 HP / 25% Shield / DORMANT');

    // ============================================================
    // R2+: ALL 6 DYNAMIC SPACE DISASTERS & EVENTS
    // ============================================================
    await cdp.evaluate(`(() => {
      warpToWorld('space');
      if (gameState.flightMode !== 'starship') toggleStarshipFlight();
    })()`, false);
    await waitFrames(cdp, 2);

    const eventTypes = [
      'METEOROID_SHOWER', 'SPACE_PIRATES', 'SOLAR_CME',
      'KESSLER_DEBRIS', 'MAGNETAR_FLARE', 'GRAVITY_ANOMALY'
    ];
    for (const evType of eventTypes) {
      const evRes = await cdp.evaluate(`(() => {
        window.AstroShift.events.clearAll();
        const trig = window.AstroShift.debug.triggerSpaceEvent('${evType}', { duration: 12 });
        const active = window.AstroShift.events.getActiveEvents();
        const root = scene.getObjectByName('AstroShift_SpaceEventsRoot');
        const comms = document.getElementById('ai-comms-panel')?.textContent || '';
        const banner = document.getElementById('ai-warning-title')?.textContent || '';
        let extra = {};
        if ('${evType}' === 'SOLAR_CME') {
          extra.solarMult = window.AstroShift.events.getSolarMultiplier();
          window.AstroShift.debug.setShield(10);
          window.AstroShift.debug.harvestTick(10);
          extra.shieldAfter = window.AstroShift.hazard.getState().shield;
        }
        return {
          trig,
          activeCount: active.length,
          activeType: active[0]?.type,
          rootChildren: root ? root.children.length : 0,
          comms,
          banner,
          extra
        };
      })()`, false);
      assert(evRes.activeCount === 1 && evRes.activeType === evType, `Event ${evType} did not activate`);
      assert(evRes.rootChildren > 0, `Event ${evType} spawned 0 3D entities`);
      assert(evRes.comms.includes(evRes.trig.title), `Event ${evType} missing from AI comms`);
      assert(evRes.banner.includes('SPACE EVENT'), `Event ${evType} missing banner headline`);
      if (evType === 'SOLAR_CME') {
        assert(evRes.extra.solarMult === 2.0, `Expected SOLAR_CME 2.0x mult, got ${evRes.extra.solarMult}`);
        assert(evRes.extra.shieldAfter >= 30, `Expected doubled harvest gain >= 30, got ${evRes.extra.shieldAfter}`);
      }
    }

    // Verify warp cleanup clears active space events
    const postWarpEvents = await cdp.evaluate(`(() => {
      window.AstroShift.debug.triggerSpaceEvent('SPACE_PIRATES', { duration: 12 });
      warpToWorld('pyros');
      return window.AstroShift.events.getActiveEvents().length;
    })()`, false);
    assert(postWarpEvents === 0, `Expected warpToWorld to clear active space events, got ${postWarpEvents}`);
    pass('R2+ Dynamic Space Events', 'All 6 astrophysical/combat events triggered, rendered 3D entities, updated HUD/comms, and cleaned up on warp');

    // ============================================================
    // R3: EXPANDED STAR SYSTEMS (8 WORLDS) & PLANET TAKEOVER
    // ============================================================
    const modalCheck = await cdp.evaluate(`(() => {
      const mp = document.getElementById('modal-planets');
      if (!mp.classList.contains('visible')) togglePlanetsModal();
      const cards = ['earth','mars','nebula','space','pyros','cryovela','obsidian','singularity'].map((id) => ({
        id,
        exists: Boolean(document.getElementById('pcard-' + id))
      }));
      document.getElementById('ptab-velapulsar').click();
      const velaCount = document.querySelectorAll('#planets-systems-grid .planet-card').length;
      document.getElementById('ptab-all').click();
      const allCount = document.querySelectorAll('#planets-systems-grid .planet-card').length;
      togglePlanetsModal();
      return { cards, velaCount, allCount };
    })()`, false);
    assert(modalCheck.cards.every((c) => c.exists), `Missing world cards: ${JSON.stringify(modalCheck.cards)}`);
    assert(modalCheck.velaCount === 3 && modalCheck.allCount === 8,
      `Expected Vela=3, All=8 cards, got Vela=${modalCheck.velaCount}, All=${modalCheck.allCount}`);

    // Warp cleanly to all 8 worlds
    for (const wid of ['earth', 'mars', 'nebula', 'space', 'pyros', 'cryovela', 'obsidian', 'singularity']) {
      const wState = await cdp.evaluate(`(() => {
        warpToWorld('${wid}');
        return {
          world: gameState.currentWorld,
          badge: document.getElementById('hud-world-badge').textContent
        };
      })()`, false);
      await waitFrames(cdp, 1);
      assert(wState.world === wid, `Failed to warp to ${wid}, got ${wState.world}`);
    }

    // Test Planet Takeover progression on 'mars' (including >=45% mid-takeover implosion trigger & 100% modal)
    await cdp.evaluate(`warpToWorld('mars')`, false);
    await waitFrames(cdp, 1);

    const takeoverRes = await cdp.evaluate(`(() => {
      // Clear 2 defense relays via projectile hits at relay radar positions -> reaches 68% and triggers mid-takeover implosion
      const targets = window.AstroShift.systems.getRadarTargets('mars').filter((t) => t.type === 'node');
      for (let i = 0; i < 2 && i < targets.length; i++) {
        const pos = new THREE.Vector3(targets[i].x, targets[i].y, targets[i].z);
        for (let hit = 0; hit < 6; hit++) {
          window.AstroShift.systems.handleProjectileHit(pos, 4.0, 40);
        }
      }
      const midProgress = window.AstroShift.systems.getTakeoverState('mars').progress;
      const midHazardPhase = window.AstroShift.hazard.getState().phase;

      // Clear 3rd relay -> 100% & opens #takeover-decision-modal
      if (targets[2]) {
        const pos3 = new THREE.Vector3(targets[2].x, targets[2].y, targets[2].z);
        for (let hit = 0; hit < 6; hit++) {
          window.AstroShift.systems.handleProjectileHit(pos3, 4.0, 40);
        }
      }
      const fullProgress = window.AstroShift.systems.getTakeoverState('mars').progress;
      const modalVisible = document.getElementById('takeover-decision-modal').classList.contains('visible');
      const tokensBefore = gameState.tokens;
      document.getElementById('btn-takeover-conquer').click();
      const tokensAfter = gameState.tokens;
      const tkFinal = window.AstroShift.systems.getTakeoverState('mars');

      // Recover mid-takeover hazard cleanly for next test
      window.AstroShift.hazard.recoverFromDestruction();
      return { midProgress, midHazardPhase, fullProgress, modalVisible, tokensBefore, tokensAfter, tkFinal };
    })()`, false);

    assert(takeoverRes.midProgress >= 45, `Expected mid-takeover progress >= 45%, got ${takeoverRes.midProgress}`);
    assert(takeoverRes.midHazardPhase === 'WARNING' || takeoverRes.midHazardPhase === 'CRITICAL',
      `Expected mid-takeover neutron implosion alert, got ${takeoverRes.midHazardPhase}`);
    assert(takeoverRes.fullProgress === 100 && takeoverRes.modalVisible === true,
      `Expected 100% takeover & decision modal visible: ${JSON.stringify(takeoverRes)}`);
    assert(takeoverRes.tkFinal.disposition === 'CONQUER' && takeoverRes.tokensAfter > takeoverRes.tokensBefore,
      'Conquer disposition did not complete cleanly');
    pass('R3 Star Systems & Planet Takeover', `All 8 worlds warped, mid-takeover implosion triggered at ${takeoverRes.midProgress}%, 100% modal & CONQUER verified`);

    // ============================================================
    // R4: #modal-settings, REALISM RENDERING, CAMERA & 6-DOF FLIGHT
    // ============================================================
    const settingsDeltas = await cdp.evaluate(`(() => {
      toggleSettingsModal();
      const modalOpen = document.getElementById('modal-settings').classList.contains('visible');

      // 1. Preset ULTRA vs PERF
      document.getElementById('preset-ultra').click();
      const ultra = {
        exposure: renderer.toneMappingExposure,
        shadows: renderer.shadowMap.enabled,
        shadowSize: sunLight.shadow.mapSize.width,
        bloom: window.AstroShift.shaders.bloomEnabled,
        atmo: window.AstroShift.shaders.atmosphereEnabled,
        envMap: Boolean(scene.environment),
        stars: window.AstroShift.shaders.starDensity
      };

      document.getElementById('preset-perf').click();
      const perf = {
        exposure: renderer.toneMappingExposure,
        shadows: renderer.shadowMap.enabled,
        bloom: window.AstroShift.shaders.bloomEnabled,
        atmo: window.AstroShift.shaders.atmosphereEnabled,
        envMap: Boolean(scene.environment),
        stars: window.AstroShift.shaders.starDensity
      };

      // 2. Individual controls on Realism & Camera/Flight tabs
      document.getElementById('preset-high').click();
      document.getElementById('tab-btn-realism').click();
      const expEl = document.getElementById('range-exposure');
      expEl.value = '1.65';
      expEl.dispatchEvent(new Event('input'));
      const customExp = renderer.toneMappingExposure;

      document.getElementById('tab-btn-flight').click();
      document.getElementById('choice-cam-cinematic').click();
      const framingCin = window.AstroShift.flight.framing;
      document.getElementById('choice-cam-cockpit').click();
      const framingCockpit = window.AstroShift.flight.framing;
      document.getElementById('choice-cam-chase').click();

      const assistEl = document.getElementById('toggle-flight-assist');
      assistEl.checked = false;
      assistEl.dispatchEvent(new Event('change'));
      const assistOff = window.AstroShift.flight.flightAssist;

      const inertiaEl = document.getElementById('range-flight-inertia');
      inertiaEl.value = '0.85';
      inertiaEl.dispatchEvent(new Event('input'));
      const inertiaHigh = window.AstroShift.flight.flightInertia;

      const sensEl = document.getElementById('range-flight-sens');
      sensEl.value = '2.0';
      sensEl.dispatchEvent(new Event('input'));
      const sensHigh = window.AstroShift.flight.flightSens;

      resetSettingsToDefault();
      toggleSettingsModal();

      return { modalOpen, ultra, perf, customExp, framingCin, framingCockpit, assistOff, inertiaHigh, sensHigh };
    })()`, false);

    assert(settingsDeltas.modalOpen === true, '#modal-settings failed to open');
    assert(settingsDeltas.ultra.bloom === true && settingsDeltas.perf.bloom === false, 'Bloom preset toggle failed');
    assert(settingsDeltas.ultra.shadows === true && settingsDeltas.perf.shadows === false, 'Shadow preset toggle failed');
    assert(settingsDeltas.ultra.shadowSize === 2048, `Expected ultra shadow map 2048, got ${settingsDeltas.ultra.shadowSize}`);
    assert(settingsDeltas.ultra.envMap === true && settingsDeltas.perf.envMap === false, 'EnvMap preset toggle failed');
    assert(settingsDeltas.ultra.stars === 'ultra' && settingsDeltas.perf.stars === 'low', 'Star density preset toggle failed');
    assert(Math.abs(settingsDeltas.customExp - 1.65) < 0.02, `Custom exposure failed: ${settingsDeltas.customExp}`);
    assert(settingsDeltas.framingCin === 'cinematic' && settingsDeltas.framingCockpit === 'cockpit', 'Camera framing toggle failed');
    assert(settingsDeltas.assistOff === false && Math.abs(settingsDeltas.inertiaHigh - 0.85) < 0.02 && Math.abs(settingsDeltas.sensHigh - 2.0) < 0.02,
      `Flight settings deltas failed: ${JSON.stringify(settingsDeltas)}`);
    pass('R4 #modal-settings Presets & Controls', 'Ultra/Perf presets, exposure=1.65, shadows=2048, bloom, envMap, framing, inertia, assist verified');

    // Exercise 6-DOF starship flight keys & KeyE rover guard
    await cdp.evaluate(`(() => {
      warpToWorld('space');
      if (gameState.flightMode !== 'starship') toggleStarshipFlight();
    })()`, false);
    await waitFrames(cdp, 2);

    const beforeFlight = await cdp.evaluate(`({
      pos: window.AstroShift.flight.getShipPosition(),
      quat: window.AstroShift.flight.getShipQuaternion()
    })`, false);

    // Hold W + Shift + A + Q + E via real CDP keyDown, step flight physics 1.2s, then release + fire Space + stage KeyX
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyA', key: 'a', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyE', key: 'e', windowsVirtualKeyCode: 69, nativeVirtualKeyCode: 69 });
    await advanceSimUntil(cdp, 1.2, `false`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyE', key: 'e', windowsVirtualKeyCode: 69, nativeVirtualKeyCode: 69 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyA', key: 'a', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 });
    await pressKey(cdp, 'Space', 80);
    await pressKey(cdp, 'KeyX', 80);
    await waitFrames(cdp, 2);

    const afterFlight = await cdp.evaluate(`({
      flightMode: gameState.flightMode,
      inVehicle: gameState.inVehicle,
      isStaged: gameState.starship.isStaged,
      speed: gameState.starship.speed,
      pos: window.AstroShift.flight.getShipPosition(),
      quat: window.AstroShift.flight.getShipQuaternion(),
      fov: camera.fov
    })`, false);

    assert(afterFlight.flightMode === 'starship' && afterFlight.inVehicle === false,
      `KeyE leaked into rover mode during starship flight! flightMode=${afterFlight.flightMode}, inVehicle=${afterFlight.inVehicle}`);
    assert(afterFlight.isStaged === true, 'KeyX stage separation failed in starship mode');
    assert(afterFlight.speed > 5, `Expected positive flight speed, got ${afterFlight.speed}`);
    const movedDist = Math.hypot(
      afterFlight.pos.x - beforeFlight.pos.x,
      afterFlight.pos.y - beforeFlight.pos.y,
      afterFlight.pos.z - beforeFlight.pos.z
    );
    assert(Number.isFinite(movedDist) && movedDist > 5, `Starship did not move in 3D space: dist=${movedDist}`);
    pass('R4 6-DOF Flight & KeyE Guard', `Moved ${movedDist.toFixed(1)}m, speed=${afterFlight.speed.toFixed(1)}, KeyE stayed in starship, KeyX staged`);

    // Final Zero-Error Check
    assert(consoleErrors.length === 0, `Console errors detected: ${JSON.stringify(consoleErrors)}`);
    assert(pageErrors.length === 0, `Page errors detected: ${JSON.stringify(pageErrors)}`);
    assert(networkFailures.length === 0, `Network failures detected: ${JSON.stringify(networkFailures)}`);
    assert(httpErrors.length === 0, `HTTP >=400 errors detected: ${JSON.stringify(httpErrors)}`);
    pass('Zero Runtime/Console/Network Errors', '0 console errors, 0 page errors, 0 network failures, 0 HTTP>=400');

    console.log(JSON.stringify({ ok: true, passed: results.length, results }, null, 2));
  } finally {
    if (cdp) { try { await cdp.close(); } catch {} }
    if (chromeProc && !chromeProc.killed) { try { chromeProc.kill('SIGKILL'); } catch {} }
    if (serverObj && serverObj.server) {
      await new Promise((r) => serverObj.server.close(() => r()));
    }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('[verify_gameplay] FAILED:', err.message || err);
  process.exitCode = 1;
});

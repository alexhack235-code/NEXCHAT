#!/usr/bin/env node
/**
 * AstroShift: Beyond Earth — Headless Chrome CDP Screenshot & Runtime Audit Script
 *
 * Uses Node 24 native http, fetch, WebSocket + headless Chrome with SwiftShader WebGL.
 * Reusable across pre-overhaul baseline and post-overhaul verification runs.
 *
 * Usage:
 *   node tests/astroshift/capture_screenshots.mjs --mode=baseline --outDir=<path>
 *   node tests/astroshift/capture_screenshots.mjs --mode=overhaul --outDir=<path>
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
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream'
};

function parseArgs(argv) {
  const args = {
    mode: 'baseline',
    outDir: '',
    port: 0,
    url: '',
    timeout: 45000,
    width: 1440,
    height: 900
  };
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const eqIdx = raw.indexOf('=');
    const key = eqIdx === -1 ? raw.slice(2) : raw.slice(2, eqIdx);
    const val = eqIdx === -1 ? 'true' : raw.slice(eqIdx + 1);
    if (key === 'mode') args.mode = val;
    else if (key === 'outDir') args.outDir = val;
    else if (key === 'port') args.port = Number(val) || 0;
    else if (key === 'url') args.url = val;
    else if (key === 'timeout') args.timeout = Number(val) || 45000;
    else if (key === 'width') args.width = Number(val) || 1440;
    else if (key === 'height') args.height = Number(val) || 900;
  }
  if (!args.outDir) {
    args.outDir = path.join(__dirname, `screenshots_${args.mode}`);
  }
  args.outDir = path.resolve(args.outDir);
  return args;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`No Chrome/Chromium executable found. Checked: ${candidates.join(', ')}`);
}

function startStaticServer(rootDir, preferredPort = 0) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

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
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Access Denied');
        return;
      }

      fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('404 Not Found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': stats.size,
          'Cache-Control': 'no-cache'
        });
        fs.createReadStream(filePath).pipe(res);
      });
    });

    server.on('error', reject);
    server.listen(preferredPort, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        port: typeof addr === 'object' && addr ? addr.port : preferredPort
      });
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
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method} failed: ${msg.error.message} (${msg.error.code})`));
          } else {
            entry.resolve(msg.result);
          }
        }
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of set) {
            try {
              fn(msg.params || {});
            } catch {
              // ignore listener exceptions
            }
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
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP socket not open for ${method}`));
    }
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
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation error';
      throw new Error(text);
    }
    return res.result ? res.result.value : undefined;
  }

  async close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close();
    }
  }
}

async function waitForCdpTarget(cdpPort, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {
      // retry until Chrome opens debugging socket
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for Chrome CDP target on port ${cdpPort}`);
}

function keyCodeMetadata(code) {
  const map = {
    KeyB: { key: 'b', vk: 66 },
    KeyW: { key: 'w', vk: 87 },
    KeyS: { key: 's', vk: 83 },
    KeyA: { key: 'a', vk: 65 },
    KeyD: { key: 'd', vk: 68 },
    KeyG: { key: 'g', vk: 71 },
    KeyH: { key: 'h', vk: 72 },
    KeyP: { key: 'p', vk: 80 },
    KeyC: { key: 'c', vk: 67 },
    KeyV: { key: 'v', vk: 86 },
    ShiftLeft: { key: 'Shift', vk: 16 },
    Space: { key: ' ', vk: 32 }
  };
  return map[code] || { key: code, vk: 0 };
}

async function pressKey(cdp, code, holdMs = 80) {
  const meta = keyCodeMetadata(code);
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    code,
    key: meta.key,
    windowsVirtualKeyCode: meta.vk,
    nativeVirtualKeyCode: meta.vk
  });
  await sleep(holdMs);
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    code,
    key: meta.key,
    windowsVirtualKeyCode: meta.vk,
    nativeVirtualKeyCode: meta.vk
  });
}

async function waitForEngineReady(cdp, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await cdp.evaluate(`(() => {
      const c = document.getElementById('game-canvas');
      const lock = document.getElementById('atomic-lock-overlay');
      const start = document.getElementById('start-overlay');
      const initialized = typeof isEngineInitialized !== 'undefined' ? Boolean(isEngineInitialized) : false;
      const hasRenderer = typeof renderer !== 'undefined' && Boolean(renderer);
      return {
        readyState: document.readyState,
        initialized,
        hasRenderer,
        canvasW: c ? c.width : 0,
        canvasH: c ? c.height : 0,
        lockDisplay: lock ? getComputedStyle(lock).display : 'missing',
        startDisplay: start ? getComputedStyle(start).display : 'missing'
      };
    })()`, false);
    if (status && status.initialized && status.hasRenderer && status.canvasW > 0 && status.canvasH > 0) {
      return status;
    }
    await sleep(200);
  }
  throw new Error('Timed out waiting for AstroShift 3D engine initialization');
}

async function waitAnimationFrames(cdp, count = 12) {
  await cdp.evaluate(`new Promise((resolve) => {
    let n = ${count};
    function tick() {
      if (--n <= 0) resolve(true);
      else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })`, true);
}

async function captureAndAnalyzePng(cdp, outPath, label) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(shot.data, 'base64');
  fs.writeFileSync(outPath, buf);

  // Decode PNG inside headless Chrome to compute luminance & non-blank pixel stats without external deps
  const pixelStats = await cdp.evaluate(`new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const sw = 160;
      const sh = 100;
      c.width = sw;
      c.height = sh;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, sw, sh);
      const data = ctx.getImageData(0, 0, sw, sh).data;
      let sumLum = 0;
      let sumSq = 0;
      let nonBlack = 0;
      const total = sw * sh;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        sumLum += lum;
        sumSq += lum * lum;
        if (data[i] > 8 || data[i + 1] > 8 || data[i + 2] > 8) nonBlack++;
      }
      const meanLum = sumLum / total;
      const variance = Math.max(0, sumSq / total - meanLum * meanLum);
      resolve({
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        meanLuminance: Number(meanLum.toFixed(2)),
        stdLuminance: Number(Math.sqrt(variance).toFixed(2)),
        nonBlackRatio: Number((nonBlack / total).toFixed(4)),
        isBlankOrFlat: (nonBlack / total) < 0.02 || Math.sqrt(variance) < 2.0
      });
    };
    img.onerror = () => resolve({ error: 'image decode failed' });
    img.src = 'data:image/png;base64,${shot.data}';
  })`, true);

  return {
    label,
    file: path.basename(outPath),
    path: outPath,
    bytes: buf.length,
    ...pixelStats
  };
}

async function collectStateSnapshot(cdp) {
  return await cdp.evaluate(`(() => {
    const c = document.getElementById('game-canvas');
    let webgl = null;
    try {
      const gl = (typeof renderer !== 'undefined' && renderer && renderer.getContext)
        ? renderer.getContext()
        : (c ? (c.getContext('webgl2') || c.getContext('webgl')) : null);
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        webgl = {
          version: gl.getParameter(gl.VERSION),
          shadingLanguageVersion: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
          vendor: gl.getParameter(gl.VENDOR),
          renderer: gl.getParameter(gl.RENDERER),
          unmaskedVendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
          unmaskedRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
          maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
          contextLost: typeof gl.isContextLost === 'function' ? gl.isContextLost() : false
        };
      }
    } catch (e) {
      webgl = { error: String(e) };
    }

    const lockEl = document.getElementById('atomic-lock-overlay');
    const startEl = document.getElementById('start-overlay');
    const badgeEl = document.getElementById('hud-world-badge');
    const shieldFill = document.getElementById('fill-shield');
    const healthFill = document.getElementById('fill-health');
    const touchEl = document.getElementById('mobile-touch-layer');

    return {
      url: location.href,
      webgl,
      canvas: c ? { width: c.width, height: c.height, clientWidth: c.clientWidth, clientHeight: c.clientHeight } : null,
      overlays: {
        lockDisplay: lockEl ? getComputedStyle(lockEl).display : null,
        startDisplay: startEl ? getComputedStyle(startEl).display : null,
        mobileTouchActive: touchEl ? touchEl.classList.contains('active') : null
      },
      hud: {
        worldBadge: badgeEl ? badgeEl.textContent : null,
        shieldWidth: shieldFill ? shieldFill.style.width : null,
        healthWidth: healthFill ? healthFill.style.width : null
      },
      engine: {
        currentWorld: typeof gameState !== 'undefined' ? gameState.currentWorld : null,
        flightMode: typeof gameState !== 'undefined' ? gameState.flightMode : null,
        starshipThrottle: typeof gameState !== 'undefined' && gameState.starship ? gameState.starship.throttle : null,
        starshipAltitude: typeof gameState !== 'undefined' && gameState.starship ? gameState.starship.altitude : null,
        cameraFar: typeof camera !== 'undefined' && camera ? camera.far : null,
        cameraFov: typeof camera !== 'undefined' && camera ? camera.fov : null,
        sceneChildren: typeof scene !== 'undefined' && scene ? scene.children.length : null,
        hasEnvironmentMap: typeof scene !== 'undefined' && scene ? Boolean(scene.environment) : null,
        shadowMapEnabled: typeof renderer !== 'undefined' && renderer && renderer.shadowMap ? renderer.shadowMap.enabled : null
      },
      astroShift: typeof window.AstroShift !== 'undefined' ? {
        version: window.AstroShift.version,
        assetsStatus: window.AstroShift.assetsStatus || null,
        snapshot: window.AstroShift.debug && typeof window.AstroShift.debug.getStateSnapshot === 'function'
          ? window.AstroShift.debug.getStateSnapshot()
          : null
      } : null
    };
  })()`, false);
}

async function runBaselineCaptures(cdp, outDir) {
  const captures = [];

  // 1. Initial Earth Metropolis view
  await waitAnimationFrames(cdp, 24);
  await sleep(600);
  const earthShot = await captureAndAnalyzePng(cdp, path.join(outDir, '01_baseline_earth.png'), '01_baseline_earth');
  earthShot.state = await collectStateSnapshot(cdp);
  captures.push(earthShot);

  // 2. Board Starship via KeyB + fly forward with KeyW
  await pressKey(cdp, 'KeyB', 90);
  await waitAnimationFrames(cdp, 8);
  await pressKey(cdp, 'KeyW', 1300);
  await waitAnimationFrames(cdp, 18);
  const starshipShot = await captureAndAnalyzePng(cdp, path.join(outDir, '02_baseline_starship.png'), '02_baseline_starship');
  starshipShot.state = await collectStateSnapshot(cdp);
  captures.push(starshipShot);

  // 3. Warp to Space
  await cdp.evaluate(`warpToWorld('space')`, false);
  await sleep(550);
  await waitAnimationFrames(cdp, 20);
  const spaceShot = await captureAndAnalyzePng(cdp, path.join(outDir, '03_baseline_space.png'), '03_baseline_space');
  spaceShot.state = await collectStateSnapshot(cdp);
  captures.push(spaceShot);

  // 4. Warp to Mars
  await cdp.evaluate(`warpToWorld('mars')`, false);
  await sleep(550);
  await waitAnimationFrames(cdp, 20);
  const marsShot = await captureAndAnalyzePng(cdp, path.join(outDir, '04_baseline_mars.png'), '04_baseline_mars');
  marsShot.state = await collectStateSnapshot(cdp);
  captures.push(marsShot);

  // 5. Open #modal-planets and #modal-settings side-by-side cleanly for visual audit
  await cdp.evaluate(`(() => {
    const mp = document.getElementById('modal-planets');
    const ms = document.getElementById('modal-settings');
    if (mp && !mp.classList.contains('visible') && typeof togglePlanetsModal === 'function') togglePlanetsModal();
    if (ms && !ms.classList.contains('visible') && typeof toggleSettingsModal === 'function') toggleSettingsModal();
    if (mp) {
      mp.style.left = '26%';
      mp.style.width = '46%';
      mp.style.maxWidth = '660px';
      mp.style.maxHeight = '86vh';
      mp.style.overflowY = 'auto';
    }
    if (ms) {
      ms.style.left = '74%';
      ms.style.width = '46%';
      ms.style.maxWidth = '660px';
      ms.style.maxHeight = '86vh';
    }
  })()`, false);
  await waitAnimationFrames(cdp, 10);
  await sleep(250);
  const modalsShot = await captureAndAnalyzePng(cdp, path.join(outDir, '05_baseline_modals.png'), '05_baseline_modals');
  modalsShot.state = await collectStateSnapshot(cdp);
  captures.push(modalsShot);

  return captures;
}

async function waitForAssetsReady(cdp, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await cdp.evaluate(`Boolean(window.AstroShift && window.AstroShift.assetsStatus && window.AstroShift.assetsStatus.ready)`, false);
    if (ready) return true;
    await sleep(150);
  }
  return false;
}

async function runOverhaulCaptures(cdp, outDir) {
  const captures = [];
  const t0 = Date.now();
  console.error('[overhaul] waiting for assetsStatus.ready...');
  await waitForAssetsReady(cdp, 20000);
  console.error('[overhaul] assets ready in', Date.now() - t0, 'ms; waiting 3 frames...');
  await waitAnimationFrames(cdp, 3);
  console.error('[overhaul] 3 frames done in', Date.now() - t0, 'ms');

  // 1. earth_sky: Earth Sky & Metropolis view
  await waitAnimationFrames(cdp, 2);
  console.error('[overhaul] capturing 01_earth_sky...');
  const earthShot = await captureAndAnalyzePng(cdp, path.join(outDir, '01_earth_sky.png'), 'earth_sky');
  earthShot.state = await collectStateSnapshot(cdp);
  captures.push(earthShot);

  // 2. space_flight: Warp to space, board Vanguard Starfighter & fly forward
  await cdp.evaluate(`warpToWorld('space')`, false);
  await sleep(250);
  await pressKey(cdp, 'KeyB', 90);
  await waitAnimationFrames(cdp, 2);
  await pressKey(cdp, 'KeyW', 600);
  await waitAnimationFrames(cdp, 3);
  console.error('[overhaul] capturing 02_space_flight...');
  const flightShot = await captureAndAnalyzePng(cdp, path.join(outDir, '02_space_flight.png'), 'space_flight');
  flightShot.state = await collectStateSnapshot(cdp);
  captures.push(flightShot);

  // 3. mothership_closeup: Frame Aegis Mothership hero vista up close
  await cdp.evaluate(`(() => {
    if (window.AstroShift && window.AstroShift.flight) {
      const f = window.AstroShift.flight;
      if (f.shipPos && f.shipQuat) {
        f.shipPos.set(-35, 92, -135);
        f.shipVelocity.set(0, 0, 0);
        f.shipQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.72);
        f._camPosInitialized = false;
      }
    }
  })()`, false);
  await waitAnimationFrames(cdp, 3);
  console.error('[overhaul] capturing 03_mothership_closeup...');
  const mothershipShot = await captureAndAnalyzePng(cdp, path.join(outDir, '03_mothership_closeup.png'), 'mothership_closeup');
  mothershipShot.state = await collectStateSnapshot(cdp);
  captures.push(mothershipShot);

  // 4. planet_orbit: Planetary Orbit (Cryo-Vela IX ringed frontier or Mars)
  await cdp.evaluate(`(() => {
    warpToWorld('cryovela');
    if (window.AstroShift && window.AstroShift.flight && window.AstroShift.flight.shipPos) {
      window.AstroShift.flight.shipPos.set(-140, 210, -340);
      window.AstroShift.flight.shipQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.35);
      window.AstroShift.flight._camPosInitialized = false;
    }
  })()`, false);
  await sleep(250);
  await waitAnimationFrames(cdp, 3);
  console.error('[overhaul] capturing 04_planet_orbit...');
  const orbitShot = await captureAndAnalyzePng(cdp, path.join(outDir, '04_planet_orbit.png'), 'planet_orbit');
  orbitShot.state = await collectStateSnapshot(cdp);
  captures.push(orbitShot);

  // 5. neutron_shield: Neutron Implosion + Solar Harvest Beam + Hex Shield Active
  await cdp.evaluate(`(() => {
    if (typeof warpToWorld === 'function') warpToWorld('singularity');
    if (window.AstroShift && window.AstroShift.debug) {
      if (typeof window.AstroShift.debug.setShield === 'function') window.AstroShift.debug.setShield(85);
      if (typeof window.AstroShift.debug.triggerImplosion === 'function') window.AstroShift.debug.triggerImplosion({ warningSeconds: 12 });
      if (typeof window.AstroShift.debug.setShield === 'function') window.AstroShift.debug.setShield(85);
    }
    if (window.AstroShift && window.AstroShift.hazard && typeof window.AstroShift.hazard.startHarvest === 'function') {
      window.AstroShift.hazard.startHarvest();
    }
  })()`, false);
  await pressKey(cdp, 'KeyG', 80);
  await sleep(250);
  await waitAnimationFrames(cdp, 3);
  console.error('[overhaul] capturing 05_neutron_shield...');
  const shieldShot = await captureAndAnalyzePng(cdp, path.join(outDir, '05_neutron_shield.png'), 'neutron_shield');
  shieldShot.state = await collectStateSnapshot(cdp);
  captures.push(shieldShot);

  // Clean hazard before UI/event captures
  await cdp.evaluate(`(() => {
    if (window.AstroShift && window.AstroShift.hazard) {
      if (typeof window.AstroShift.hazard.stopHarvest === 'function') window.AstroShift.hazard.stopHarvest();
      if (typeof window.AstroShift.hazard.recoverFromDestruction === 'function') window.AstroShift.hazard.recoverFromDestruction();
    }
  })()`, false);

  // 6. modal_planets: Expanded 3 Star Systems / 8 Worlds modal
  await cdp.evaluate(`(() => {
    const ms = document.getElementById('modal-settings');
    if (ms && ms.classList.contains('visible') && typeof toggleSettingsModal === 'function') toggleSettingsModal();
    const mp = document.getElementById('modal-planets');
    if (mp && !mp.classList.contains('visible') && typeof togglePlanetsModal === 'function') togglePlanetsModal();
  })()`, false);
  await waitAnimationFrames(cdp, 2);
  console.error('[overhaul] capturing 06_modal_planets...');
  const modalPlanetsShot = await captureAndAnalyzePng(cdp, path.join(outDir, '06_modal_planets.png'), 'modal_planets');
  modalPlanetsShot.state = await collectStateSnapshot(cdp);
  captures.push(modalPlanetsShot);

  // 7. modal_settings: Overhauled Realism & Shaders Settings Modal
  await cdp.evaluate(`(() => {
    const mp = document.getElementById('modal-planets');
    if (mp && mp.classList.contains('visible') && typeof togglePlanetsModal === 'function') togglePlanetsModal();
    const ms = document.getElementById('modal-settings');
    if (ms && !ms.classList.contains('visible') && typeof toggleSettingsModal === 'function') toggleSettingsModal();
    if (typeof switchSettingsTab === 'function') switchSettingsTab('realism');
  })()`, false);
  await waitAnimationFrames(cdp, 2);
  console.error('[overhaul] capturing 07_modal_settings...');
  const modalSettingsShot = await captureAndAnalyzePng(cdp, path.join(outDir, '07_modal_settings.png'), 'modal_settings');
  modalSettingsShot.state = await collectStateSnapshot(cdp);
  captures.push(modalSettingsShot);

  // 8. space_events: Dynamic Space Disasters (Space Pirates + Meteoroid Shower)
  await cdp.evaluate(`(() => {
    const ms = document.getElementById('modal-settings');
    if (ms && ms.classList.contains('visible') && typeof toggleSettingsModal === 'function') toggleSettingsModal();
    if (typeof warpToWorld === 'function') warpToWorld('space');
    if (window.AstroShift && window.AstroShift.debug && typeof window.AstroShift.debug.triggerSpaceEvent === 'function') {
      window.AstroShift.debug.triggerSpaceEvent('SPACE_PIRATES', { duration: 15 });
      window.AstroShift.debug.triggerSpaceEvent('METEOROID_SHOWER', { duration: 15 });
    }
  })()`, false);
  await sleep(300);
  await waitAnimationFrames(cdp, 3);
  console.error('[overhaul] capturing 08_space_events...');
  const eventsShot = await captureAndAnalyzePng(cdp, path.join(outDir, '08_space_events.png'), 'space_events');
  eventsShot.state = await collectStateSnapshot(cdp);
  captures.push(eventsShot);

  return captures;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });

  const chromeExe = findChromeExecutable();
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astroshift-cdp-'));

  let serverObj = null;
  let chromeProc = null;
  let cdp = null;

  const consoleMessages = [];
  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  const logEntries = [];
  const networkFailures = [];
  const httpErrors = [];

  try {
    let targetUrl = args.url;
    if (!targetUrl) {
      serverObj = await startStaticServer(WORKSPACE_ROOT, args.port);
      targetUrl = `http://127.0.0.1:${serverObj.port}/dom.html?unlocked=1&autostart=1`;
    }

    const chromeArgs = [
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
      `--window-size=${args.width},${args.height}`,
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank'
    ];

    chromeProc = spawn(chromeExe, chromeArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });

    const target = await waitForCdpTarget(cdpPort, args.timeout);
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: args.width,
      height: args.height,
      deviceScaleFactor: 1,
      mobile: false
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      const text = (params.args || [])
        .map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type || ''))
        .join(' ');
      const entry = {
        type: params.type,
        text,
        timestamp: params.timestamp || Date.now()
      };
      consoleMessages.push(entry);
      if (params.type === 'error') consoleErrors.push(entry);
      else if (params.type === 'warning') consoleWarnings.push(entry);
    });

    cdp.on('Runtime.exceptionThrown', (params) => {
      const d = params.exceptionDetails || {};
      pageErrors.push({
        text: d.text || 'Uncaught exception',
        description: d.exception?.description || null,
        url: d.url || null,
        lineNumber: d.lineNumber,
        columnNumber: d.columnNumber
      });
    });

    cdp.on('Log.entryAdded', (params) => {
      const entry = params.entry || {};
      logEntries.push(entry);
      if (entry.level === 'error') {
        consoleErrors.push({
          type: 'browser-log-error',
          source: entry.source,
          text: entry.text,
          url: entry.url
        });
      }
    });

    cdp.on('Network.loadingFailed', (params) => {
      networkFailures.push({
        requestId: params.requestId,
        type: params.type,
        errorText: params.errorText,
        canceled: Boolean(params.canceled),
        blockedReason: params.blockedReason || null
      });
    });

    cdp.on('Network.responseReceived', (params) => {
      const resp = params.response || {};
      if (resp.status >= 400) {
        httpErrors.push({
          url: resp.url,
          status: resp.status,
          statusText: resp.statusText,
          type: params.type
        });
      }
    });

    const loadDone = new Promise((resolve) => {
      cdp.on('Page.loadEventFired', resolve);
    });

    await cdp.send('Page.navigate', { url: targetUrl });
    await Promise.race([loadDone, sleep(args.timeout)]);

    const engineReady = await waitForEngineReady(cdp, args.timeout);
    await sleep(1000);

    const captures = args.mode === 'overhaul'
      ? await runOverhaulCaptures(cdp, args.outDir)
      : await runBaselineCaptures(cdp, args.outDir);

    const finalState = await collectStateSnapshot(cdp);

    const report = {
      mode: args.mode,
      timestamp: new Date().toISOString(),
      targetUrl,
      viewport: { width: args.width, height: args.height },
      chromeExecutable: chromeExe,
      engineReady,
      webgl: finalState.webgl,
      astroShift: finalState.astroShift,
      captures,
      telemetry: {
        consoleErrorCount: consoleErrors.length,
        consoleWarningCount: consoleWarnings.length,
        pageErrorCount: pageErrors.length,
        networkFailureCount: networkFailures.length,
        httpErrorCount: httpErrors.length,
        consoleErrors,
        consoleWarnings,
        pageErrors,
        networkFailures,
        httpErrors,
        logEntries: logEntries.slice(0, 100)
      }
    };

    const reportJson = JSON.stringify(report, null, 2);
    const reportPath = path.join(args.outDir, 'report.json');
    fs.writeFileSync(reportPath, reportJson, 'utf8');
    if (args.mode === 'baseline') {
      fs.writeFileSync(path.join(args.outDir, 'baseline_report.json'), reportJson, 'utf8');
    }

    console.log(JSON.stringify({
      ok: true,
      mode: args.mode,
      outDir: args.outDir,
      reportPath,
      captures: captures.map((c) => ({
        file: c.file,
        bytes: c.bytes,
        meanLuminance: c.meanLuminance,
        stdLuminance: c.stdLuminance,
        nonBlackRatio: c.nonBlackRatio,
        isBlankOrFlat: c.isBlankOrFlat
      })),
      telemetrySummary: {
        consoleErrorCount: consoleErrors.length,
        consoleWarningCount: consoleWarnings.length,
        pageErrorCount: pageErrors.length,
        networkFailureCount: networkFailures.length,
        httpErrorCount: httpErrors.length
      }
    }, null, 2));
  } finally {
    if (cdp) {
      try { await cdp.close(); } catch {}
    }
    if (chromeProc && !chromeProc.killed) {
      try {
        chromeProc.kill('SIGKILL');
      } catch {}
    }
    if (serverObj && serverObj.server) {
      await new Promise((resolve) => serverObj.server.close(() => resolve()));
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Chrome on Windows can hold lock files briefly after kill
    }
  }
}

main().catch((err) => {
  console.error('[capture_screenshots] FATAL:', err);
  process.exitCode = 1;
});

#!/usr/bin/env node
/**
 * AstroShift: Beyond Earth — Branching Story Graph & Zero-Dead-End Verification (M7)
 *
 * Verifies window.AstroShift.story.validateGraph() and exercises live UI/gameplay paths
 * across Acts 1-4 reaching all 6 distinct endings plus Replay from Act 3 & New Campaign.
 *
 * Usage:
 *   node tests/astroshift/verify_story_graph.mjs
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
  '.css': 'text/css; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary'
};

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function assert(cond, msg) { if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`); }

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('No Chrome executable found');
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      let reqPath = (req.url || '/').split('?')[0];
      if (reqPath === '/') reqPath = '/dom.html';
      const filePath = path.resolve(rootDir, reqPath.replace(/^\/+/, ''));
      if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) { res.writeHead(404); res.end('Not found'); return; }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Content-Length': stats.size });
        fs.createReadStream(filePath).pipe(res);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

class CdpClient {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.ws = null; this.nextId = 1; this.pending = new Map(); this.listeners = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(e.error || new Error('WS error')), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error.message)); else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const s = this.listeners.get(msg.method);
        if (s) for (const fn of s) { try { fn(msg.params || {}); } catch {} }
      }
    });
  }
  on(m, fn) { if (!this.listeners.has(m)) this.listeners.set(m, new Set()); this.listeners.get(m).add(fn); }
  send(m, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method: m, params }));
    });
  }
  async evaluate(expr, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    return res.result ? res.result.value : undefined;
  }
  async close() { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close(); }
}

async function waitForCdpTarget(cdpPort, timeoutMs = 20000) {
  const dl = Date.now() + timeoutMs;
  while (Date.now() < dl) {
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (r.ok) {
        const page = (await r.json()).find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {}
    await sleep(120);
  }
  throw new Error('Timed out waiting for CDP target');
}

async function clickStoryChoice(cdp, choiceId) {
  const clicked = await cdp.evaluate(`(() => {
    window.AstroShift.story.openChoiceModal();
    const btn = document.querySelector('#story-choices-container button[data-choice-id="${choiceId}"]');
    if (!btn) return false;
    btn.click();
    return window.AstroShift.story.getState().currentNodeId;
  })()`, false);
  assert(clicked, `Story choice button "${choiceId}" not found/clickable`);
  return clicked;
}

async function main() {
  const chromeExe = findChromeExecutable();
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astroshift-story-'));
  let serverObj = null;
  let chromeProc = null;
  let cdp = null;
  const errors = [];
  const reachedEndings = new Set();

  try {
    serverObj = await startStaticServer(WORKSPACE_ROOT);
    const url = `http://127.0.0.1:${serverObj.port}/dom.html?unlocked=1&autostart=1`;

    chromeProc = spawn(chromeExe, [
      '--headless=new', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage',
      '--mute-audio', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,900', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${userDataDir}`, 'about:blank'
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    const target = await waitForCdpTarget(cdpPort);
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description).join(' ')); });
    cdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));

    const loadDone = new Promise((r) => cdp.on('Page.loadEventFired', r));
    await cdp.send('Page.navigate', { url });
    await Promise.race([loadDone, sleep(25000)]);

    const dl = Date.now() + 65000;
    while (Date.now() < dl) {
      const ok = await cdp.evaluate(`Boolean(window.AstroShift && window.AstroShift.story && window.AstroShift.assetsStatus?.ready)`, false);
      if (ok) break;
      await sleep(150);
    }

    // Disable auto events during deterministic graph traversal
    await cdp.evaluate(`if (window.AstroShift.events) window.AstroShift.events.setAutoEnabled(false);`, false);

    // 1. Static & Reachability Validation via story.validateGraph()
    const validation = await cdp.evaluate(`window.AstroShift.story.validateGraph()`, false);
    assert(validation && validation.valid === true, `validateGraph() failed: ${JSON.stringify(validation)}`);
    assert(validation.deadEnds.length === 0, `Dead ends found: ${JSON.stringify(validation.deadEnds)}`);
    assert(validation.reachableEndings.length === 6, `Expected 6 reachable endings, got ${validation.reachableEndings.length}`);
    console.log(`[PASS] Graph Validation — ${validation.nodeCount} nodes, ${validation.reachableEndings.length}/6 endings reachable, ${validation.totalPaths} paths, 0 dead-ends`);

    // 2. Path 1: UI Choices + Obsidian Conquest -> ENDING_GALACTIC_HEGEMON
    await clickStoryChoice(cdp, 'DIRECTIVE_EXPAND');
    await clickStoryChoice(cdp, 'BRANCH_CONQUEST');
    await clickStoryChoice(cdp, 'CHOICE_SAVE_FLEET');
    const end1 = await cdp.evaluate(`(() => {
      window.AstroShift.debug.completeTakeover('obsidian', 'CONQUER');
      return {
        node: window.AstroShift.story.getState().currentNodeId,
        modalVisible: document.getElementById('story-ending-modal').classList.contains('visible'),
        title: document.getElementById('story-ending-title').textContent
      };
    })()`, false);
    assert(end1.node === 'ENDING_GALACTIC_HEGEMON' && end1.modalVisible && end1.title.includes('GALACTIC HEGEMON'),
      `Path 1 failed: ${JSON.stringify(end1)}`);
    reachedEndings.add(end1.node);
    console.log(`[PASS] Path 1 -> ${end1.node}`);

    // 3. Test REPLAY FROM ACT 3 -> Path 2: Overcharge + Singularity -> ENDING_ROGUE_SINGULARITY
    const replayCheck = await cdp.evaluate(`(() => {
      document.getElementById('btn-story-replay-act3').click();
      return {
        node: window.AstroShift.story.getState().currentNodeId,
        choiceVisible: document.getElementById('story-choice-modal').classList.contains('visible')
      };
    })()`, false);
    assert(replayCheck.node === 'ACT_3_PULSAR_CRISIS' && replayCheck.choiceVisible,
      `Replay from Act 3 failed: ${JSON.stringify(replayCheck)}`);
    await clickStoryChoice(cdp, 'CHOICE_OVERCHARGE_CORE');
    const end2 = await cdp.evaluate(`(() => {
      window.AstroShift.debug.completeTakeover('singularity', 'CONQUER');
      return {
        node: window.AstroShift.story.getState().currentNodeId,
        modalVisible: document.getElementById('story-ending-modal').classList.contains('visible')
      };
    })()`, false);
    assert(end2.node === 'ENDING_ROGUE_SINGULARITY' && end2.modalVisible, `Path 2 failed: ${JSON.stringify(end2)}`);
    reachedEndings.add(end2.node);
    console.log(`[PASS] Path 2 (Replay from Act 3) -> ${end2.node}`);

    // 4. Test NEW CAMPAIGN -> Path 3: Live Gameplay Event-Driven Path -> ENDING_SOLARIS_CUSTODIAN
    const newCamp = await cdp.evaluate(`(() => {
      document.getElementById('btn-story-new-campaign').click();
      return {
        node: window.AstroShift.story.getState().currentNodeId,
        shield: window.AstroShift.hazard.getState().shield
      };
    })()`, false);
    assert(newCamp.node === 'ACT_1_EXODUS' && newCamp.shield === 20, `New campaign reset failed: ${JSON.stringify(newCamp)}`);

    // Live gameplay triggers: Mars liberate (Act1->Act2), Branch Alliance (Act2), Warp CryoVela (Act2->Act3), Implosion survive (Act3->Act4), Obsidian liberate (->ENDING_SOLARIS_CUSTODIAN)
    await cdp.evaluate(`window.AstroShift.debug.completeTakeover('mars', 'LIBERATE')`, false);
    await clickStoryChoice(cdp, 'BRANCH_ALLIANCE');
    await cdp.evaluate(`warpToWorld('cryovela')`, false);
    await cdp.evaluate(`(() => {
      window.AstroShift.debug.triggerImplosion({ warningSeconds: 1.8 });
      window.AstroShift.debug.setShield(90);
      if (!window.AstroShift.hazard.getState().shieldActive) window.AstroShift.hazard.toggleShield();
      let stamp = performance.now() + 2000;
      for (let i = 0; i < 120; i++) {
        stamp += 50;
        window.AstroShift.tick(0.05, stamp);
        if (window.AstroShift.story.getState().currentNodeId === 'ACT_4_CITADEL_CONVERGENCE') break;
      }
    })()`, false);
    const end3 = await cdp.evaluate(`(() => {
      const preNode = window.AstroShift.story.getState().currentNodeId;
      window.AstroShift.debug.completeTakeover('obsidian', 'LIBERATE');
      return {
        preNode,
        node: window.AstroShift.story.getState().currentNodeId,
        modalVisible: document.getElementById('story-ending-modal').classList.contains('visible')
      };
    })()`, false);
    assert(end3.preNode === 'ACT_4_CITADEL_CONVERGENCE' && end3.node === 'ENDING_SOLARIS_CUSTODIAN' && end3.modalVisible,
      `Path 3 failed: ${JSON.stringify(end3)}`);
    reachedEndings.add(end3.node);
    console.log(`[PASS] Path 3 (Live Takeover + Warp + Shielded Implosion) -> ${end3.node}`);

    // 5. Path 4: Core Harvest -> ENDING_DYSON_ASCENDANCY
    await cdp.evaluate(`document.getElementById('btn-story-new-campaign').click()`, false);
    await clickStoryChoice(cdp, 'DIRECTIVE_SCIENCE');
    await clickStoryChoice(cdp, 'BRANCH_EXPLOIT');
    await clickStoryChoice(cdp, 'CHOICE_SAVE_FLEET');
    const end4 = await cdp.evaluate(`(() => {
      window.AstroShift.debug.completeTakeover('obsidian', 'HARVEST_CORE');
      return window.AstroShift.story.getState().currentNodeId;
    })()`, false);
    assert(end4 === 'ENDING_DYSON_ASCENDANCY', `Path 4 failed: got ${end4}`);
    reachedEndings.add(end4);
    console.log(`[PASS] Path 4 -> ${end4}`);

    // 6. Path 5: Evacuate / Phoenix Choice -> ENDING_PHOENIX_ARK
    await cdp.evaluate(`document.getElementById('btn-story-new-campaign').click()`, false);
    await clickStoryChoice(cdp, 'DIRECTIVE_RECON');
    await clickStoryChoice(cdp, 'BRANCH_ALLIANCE');
    await clickStoryChoice(cdp, 'CHOICE_EVACUATE');
    const end5 = await clickStoryChoice(cdp, 'CLIMAX_PHOENIX');
    assert(end5 === 'ENDING_PHOENIX_ARK', `Path 5 failed: got ${end5}`);
    reachedEndings.add(end5);
    console.log(`[PASS] Path 5 -> ${end5}`);

    // 7. Path 6: Unshielded Climax Implosion -> Accept Abyssal Collapse -> ENDING_ABYSSAL_COLLAPSE
    await cdp.evaluate(`document.getElementById('btn-story-new-campaign').click()`, false);
    await clickStoryChoice(cdp, 'DIRECTIVE_EXPAND');
    await clickStoryChoice(cdp, 'BRANCH_CONQUEST');
    await clickStoryChoice(cdp, 'CHOICE_SAVE_FLEET');
    const overlayShown = await cdp.evaluate(`(() => {
      if (window.AstroShift.hazard.getState().shieldActive) window.AstroShift.hazard.toggleShield();
      window.AstroShift.debug.setShield(10);
      window.AstroShift.debug.triggerImplosion({ warningSeconds: 1.8 });
      let stamp = performance.now() + 10000;
      for (let i = 0; i < 120; i++) {
        stamp += 50;
        window.AstroShift.tick(0.05, stamp);
        if (document.getElementById('ship-destroyed-overlay').classList.contains('visible')) break;
      }
      return document.getElementById('ship-destroyed-overlay').classList.contains('visible');
    })()`, false);
    assert(overlayShown, 'Ship destroyed overlay did not appear in Act 4 unshielded implosion');
    const end6 = await cdp.evaluate(`(() => {
      document.getElementById('btn-accept-collapse').click();
      return {
        node: window.AstroShift.story.getState().currentNodeId,
        endingVisible: document.getElementById('story-ending-modal').classList.contains('visible')
      };
    })()`, false);
    assert(end6.node === 'ENDING_ABYSSAL_COLLAPSE' && end6.endingVisible, `Path 6 failed: ${JSON.stringify(end6)}`);
    reachedEndings.add(end6.node);
    console.log(`[PASS] Path 6 (Unshielded Collapse) -> ${end6.node}`);

    assert(reachedEndings.size === 6, `Expected 6 distinct endings traversed, got ${reachedEndings.size}`);
    assert(errors.length === 0, `Runtime errors during story traversal: ${JSON.stringify(errors)}`);

    console.log(JSON.stringify({
      ok: true,
      validation,
      reachedEndings: Array.from(reachedEndings),
      errorCount: errors.length
    }, null, 2));
  } finally {
    if (cdp) { try { await cdp.close(); } catch {} }
    if (chromeProc && !chromeProc.killed) { try { chromeProc.kill('SIGKILL'); } catch {} }
    if (serverObj && serverObj.server) await new Promise((r) => serverObj.server.close(() => r()));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('[verify_story_graph] FAILED:', err.message || err);
  process.exitCode = 1;
});

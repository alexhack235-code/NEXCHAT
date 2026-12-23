#!/usr/bin/env node
/**
 * AstroShift: Beyond Earth — Workspace Isolation Audit (R5)
 *
 * Verifies zero modifications to unrelated NEXCHAT HTML, CSS, JS, React, backend, or build config files.
 * Allowed modified/untracked paths:
 *   - dom.html
 *   - assets/astroshift/**
 *   - js/astroshift/**
 *   - tools/blender_astroshift/**
 *   - unity/AstroShiftBeyondEarth/**
 *   - tests/astroshift/**
 *
 * Usage:
 *   node tests/astroshift/verify_isolation.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..');

const ALLOWED_EXACT = new Set(['dom.html']);
const ALLOWED_PREFIXES = [
  'assets/astroshift/',
  'js/astroshift/',
  'tools/blender_astroshift/',
  'unity/AstroShiftBeyondEarth/',
  'tests/astroshift/'
];

const UNTOUCHABLE_EXPLICIT_FILES = [
  'index.html', 'chat.html', 'landing.html', 'ai-chat.html', 'admin-dashboard.html',
  'advertisement.html', 'cart.html', 'chat-gpt-style.html', 'link-device.html',
  'privacy.html', 'profile-avatars.html', 'profile-upload.html', 'reels.html',
  'register.html', 'reset.html', 'setup-chatgpt.html', 'terminal.html',
  'terms.html', 'vault.html',
  'advertisement.css', 'chat.css', 'chat2.css', 'extension-hub.css', 'landing.css',
  'link-device.css', 'login.css', 'profile-upload.css', 'reels.css', 'register.css', 'reset.css',
  'auth.js', 'chat.js', 'chat2.js', 'chat-navigation.js', 'messaging-features.js',
  'chronex-ai-service.js', 'global-exports.js', 'pwa-install.js', 'security-manager.js',
  'js/cyber-features-suite.js', 'js/landing-3d.js', 'js/landing-scroll.js',
  'js/three.min.js', 'js/GLTFLoader.js', 'js/DRACOLoader.js',
  'serve.cjs', 'server.cjs', 'package.json', 'vite.config.js', 'vercel.json'
];

function isAllowedPath(relPath) {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (ALLOWED_EXACT.has(norm)) return true;
  return ALLOWED_PREFIXES.some((p) => norm.startsWith(p));
}

function sha256(filePath) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(filePath));
  return h.digest('hex');
}

function runGit(args) {
  return execFileSync('git', args, { cwd: WORKSPACE_ROOT, encoding: 'utf8' });
}

function main() {
  const diffRaw = runGit(['diff', '--name-only']);
  const cachedRaw = runGit(['diff', '--cached', '--name-only']);
  const statusRaw = runGit(['status', '--porcelain', '-uall']);

  const changedFiles = new Set();
  for (const line of [diffRaw, cachedRaw].join('\n').split(/\r?\n/)) {
    const t = line.trim();
    if (t) changedFiles.add(t.replace(/\\/g, '/'));
  }

  const untrackedFiles = [];
  for (const line of statusRaw.split(/\r?\n/)) {
    if (!line || line.length < 4) continue;
    const code = line.slice(0, 2);
    let filePart = line.slice(3).trim();
    if (filePart.startsWith('"') && filePart.endsWith('"')) {
      filePart = filePart.slice(1, -1);
    }
    if (filePart.includes(' -> ')) {
      filePart = filePart.split(' -> ').pop();
    }
    const norm = filePart.replace(/\\/g, '/');
    if (code === '??') untrackedFiles.push(norm);
    else changedFiles.add(norm);
  }

  const violations = [];
  for (const f of [...changedFiles, ...untrackedFiles]) {
    if (!isAllowedPath(f)) {
      violations.push(f);
    }
  }

  // Verify explicit untouchable NEXCHAT files against HEAD git blobs (using git hash-object so CRLF autocrlf is honored)
  const existingExplicit = UNTOUCHABLE_EXPLICIT_FILES.filter((rel) => fs.existsSync(path.join(WORKSPACE_ROOT, rel)));
  const headMismatches = [];
  const hashChecks = [];

  if (existingExplicit.length > 0) {
    const workHashesRaw = execFileSync('git', ['hash-object', '--stdin-paths'], {
      cwd: WORKSPACE_ROOT,
      input: existingExplicit.join('\n') + '\n',
      encoding: 'utf8'
    }).trim().split(/\r?\n/);

    existingExplicit.forEach((rel, idx) => {
      const workBlobHash = workHashesRaw[idx] || null;
      let headBlobHash = null;
      try {
        headBlobHash = runGit(['rev-parse', `HEAD:${rel}`]).trim();
      } catch {
        headBlobHash = null;
      }
      const match = headBlobHash === null || workBlobHash === headBlobHash;
      if (!match) headMismatches.push(rel);
      hashChecks.push({ file: rel, gitBlobSha1: workBlobHash, matchesHead: match });
    });
  }

  if (violations.length > 0 || headMismatches.length > 0) {
    console.error(JSON.stringify({
      ok: false,
      violations,
      headMismatches,
      changedFiles: Array.from(changedFiles),
      untrackedFilesCount: untrackedFiles.length,
      sampleUntracked: untrackedFiles.slice(0, 20)
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log(JSON.stringify({
    ok: true,
    changedFiles: Array.from(changedFiles),
    untrackedFilesCount: untrackedFiles.length,
    untouchableFilesVerified: hashChecks.length,
    violations: [],
    headMismatches: []
  }, null, 2));
}

main();

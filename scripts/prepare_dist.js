import fs from 'fs';
import path from 'path';
import * as esbuild from 'esbuild';

const distDir = path.resolve('dist');
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

// Clean stale folders and legacy/unneeded root JS files that should never be exposed in dist/
['src', 'assets'].forEach((f) => {
  const p = path.join(distDir, f);
  if (fs.existsSync(p)) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {}
  }
});

const staleRootFiles = [
  'chat2.js',
  'auth.js',
  'linode-terminal-server.js',
  'ecosystem.config.js',
  'next.config.js',
  'middleware.js',
  'vite.config.js',
  'firebase-config.js',
  'firebase-public-config.js',
  'firebase-secondary-public-config.js',
  'gemini-config.js',
  'global-exports.js',
  'messaging-features.js',
  'chat-navigation.js',
  'button-setup.js',
  'pwa-install.js',
  'security-manager.js',
  'call-history.js',
  'app-prompt.js',
  'chat-gpt-integration.js',
  'chronex-ai-service.js',
];
for (const f of staleRootFiles) {
  const p = path.join(distDir, f);
  if (fs.existsSync(p)) {
    try { fs.rmSync(p, { force: true }); } catch (_) {}
  }
}

const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.dll', '.pdb', '.so', '.dylib', '.lib', '.meta', '.cs', '.unity',
  '.cjs', '.mjs', '.ts', '.tsx', '.jsx', '.rs', '.c', '.h', '.asm', '.md', '.map', '.txt', '.log'
]);

function minifyJsCode(code, isEsm = false) {
  const res = esbuild.transformSync(code, {
    minify: true,
    legalComments: 'none',
    loader: 'js',
    format: isEsm ? 'esm' : undefined,
  });
  return res.code;
}

function copyAndMinifyStaticFile(src, dest, { minifyJs = false } = {}) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) return;
  const ext = path.extname(src).toLowerCase();
  const fileName = path.basename(src);
  if (BLOCKED_EXTENSIONS.has(ext)) return;
  if (fileName === 'fortress-native-engine.js') return;
  if (fileName.includes('NormalDX') || fileName.includes('Displacement')) return;
  if (stat.size > 8 * 1024 * 1024) return;

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (minifyJs && ext === '.js') {
    const raw = fs.readFileSync(src, 'utf8');
    fs.writeFileSync(dest, minifyJsCode(raw, false));
  } else {
    fs.copyFileSync(src, dest);
  }
}

function copyRecursive(src, dest, { minifyJs = false } = {}) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    const base = path.basename(src);
    if (['Builds', 'node_modules', '.git', 'dist-apk', 'android', 'Scenes', 'Scripts', 'Resources', 'WebGLTemplates', 'languages', 'native'].includes(base)) return;
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      copyRecursive(path.join(src, child), path.join(dest, child), { minifyJs });
    }
  } else {
    copyAndMinifyStaticFile(src, dest, { minifyJs });
  }
}

// 1. Copy static asset folders (do NOT copy raw unbundled `src` tree blindly!)
const folders = ['public', 'assets', 'favicons', 'js', 'css', 'styles', 'Canada'];
for (const folder of folders) {
  const srcPath = path.resolve(folder);
  if (fs.existsSync(srcPath)) {
    const shouldMinifyFolderJs = folder === 'js';
    if (folder === 'public') {
      for (const child of fs.readdirSync(srcPath)) {
        copyRecursive(path.join(srcPath, child), path.join(distDir, child), { minifyJs: shouldMinifyFolderJs });
      }
    } else {
      copyRecursive(srcPath, path.join(distDir, folder), { minifyJs: shouldMinifyFolderJs });
    }
    console.log(`[prepare_dist.js] Synced folder: ${folder}`);
  }
}

// 2. Sync root web assets first (strictly excluding server/config/Vite-already-bundled JS files)
const rootWebExtensions = new Set(['.css', '.json', '.svg', '.ico', '.png', '.jpg', '.webp', '.html']);
const allowedUnbundledRootJs = new Set(['auth.js', 'sw.js', 'firebase-messaging-sw.js']);
const sensitiveFiles = new Set([
  'NEXCHAT_API_KEYS_FOR_DEVELOPER.txt', 'FIREBASE-SECURITY-RULES.txt', 'FIREBASE-STORAGE-RULES.txt',
  'REALTIME-DATABASE-RULES.txt', 'AI_NEXT_TASKS.txt', 'NEXCHAT_BUG_HUNT_REPORT.txt', 'swarm-report.txt',
  'tunnel_url.txt', 'email-config.json', 'email-config.example.json', 'config.json', 'package.json',
  'package-lock.json', 'vercel.json', 'firebase.json', 'firebase.secondary.json', 'firestore.indexes.json',
  'firestore2.indexes.json', 'tsconfig.json', 'middleware.js', 'cors.json', 'firebase-storage-cors.json'
]);
const allowedExtraFiles = new Set(['robots.txt', 'sitemap.xml']);

const rootFiles = fs.readdirSync('.').filter((file) => {
  if (sensitiveFiles.has(file) || file.startsWith('.')) return false;
  if (allowedExtraFiles.has(file)) return true;
  const ext = path.extname(file).toLowerCase();
  if (ext === '.js') return allowedUnbundledRootJs.has(file);
  return rootWebExtensions.has(ext);
});

const forceOverwriteRootFiles = ['admin-dashboard.html'];
for (const file of rootFiles) {
  const destPath = path.join(distDir, file);
  const ext = path.extname(file).toLowerCase();
  if (ext === '.js' && fs.existsSync(destPath) && !allowedUnbundledRootJs.has(file)) {
    continue;
  }
  const shouldOverwrite = forceOverwriteRootFiles.some((prefix) => file.includes(prefix)) || allowedUnbundledRootJs.has(file);
  if (shouldOverwrite || !fs.existsSync(destPath)) {
    fs.copyFileSync(path.resolve(file), destPath);
    console.log(`[prepare_dist.js] Synced root asset: ${file}`);
  }
}

// 3. Collect ONLY runtime-referenced `src/...` files from built dist/*.html (and admin-dashboard.html)
const runtimeSrcPaths = new Set();
const runtimeEsmSrcPaths = new Set();

const distHtmlFiles = fs.readdirSync(distDir).filter((f) => f.toLowerCase().endsWith('.html'));
for (const htmlName of distHtmlFiles) {
  const htmlText = fs.readFileSync(path.join(distDir, htmlName), 'utf8');

  // Detect any quoted src/... asset paths remaining in dist HTML (classic scripts, NexOnDemandLoader, CSS, opt-in loaders)
  const pathRe = /['"](?:\.?\/)?(src\/[^'"?#\s<>]+)(?:[?#][^'"]*)?['"]/g;
  let m;
  while ((m = pathRe.exec(htmlText)) !== null) {
    runtimeSrcPaths.add(m[1].replace(/\\/g, '/'));
  }

  // Detect ES module tags in HTML that survived Vite (e.g. query-pinned ?v=1.0)
  const modTagRe = /<script[^>]*type=["']module["'][^>]*src=["'](?:\.?\/)?(src\/[^'"?#]+)(?:[?#][^'"]*)?["']/gi;
  while ((m = modTagRe.exec(htmlText)) !== null) {
    runtimeEsmSrcPaths.add(m[1].replace(/\\/g, '/'));
  }

  // Detect MODULE_SCRIPTS entries flagged `: 1` in NexOnDemandLoader
  const modMapMatch = htmlText.match(/var MODULE_SCRIPTS\s*=\s*\{([\s\S]*?)\};/);
  if (modMapMatch) {
    const entryRe = /['"](?:\.?\/)?(src\/[^'"]+)['"]\s*:\s*1/g;
    while ((m = entryRe.exec(modMapMatch[1])) !== null) {
      runtimeEsmSrcPaths.add(m[1].replace(/\\/g, '/'));
    }
  }
}

let copiedRuntimeSrcCount = 0;
let bundledEsmSrcCount = 0;
for (const relPath of runtimeSrcPaths) {
  const srcPath = path.resolve(relPath);
  if (!fs.existsSync(srcPath) || fs.statSync(srcPath).isDirectory()) continue;
  const ext = path.extname(srcPath).toLowerCase();
  const fileName = path.basename(srcPath);
  if (BLOCKED_EXTENSIONS.has(ext) || fileName === 'fortress-native-engine.js') continue;

  const destPath = path.join(distDir, relPath);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  if (ext === '.js' && runtimeEsmSrcPaths.has(relPath)) {
    // Bundle relative imports inline + minify so dynamic ES modules work without exposing raw internal dependency trees
    esbuild.buildSync({
      entryPoints: [srcPath],
      bundle: true,
      minify: true,
      legalComments: 'none',
      format: 'esm',
      external: ['https://*', 'http://*'],
      outfile: destPath,
    });
    bundledEsmSrcCount++;
  } else if (ext === '.js') {
    const raw = fs.readFileSync(srcPath, 'utf8');
    fs.writeFileSync(destPath, minifyJsCode(raw, false));
    copiedRuntimeSrcCount++;
  } else {
    fs.copyFileSync(srcPath, destPath);
    copiedRuntimeSrcCount++;
  }
}
console.log(`[prepare_dist.js] Allowlisted & minified ${copiedRuntimeSrcCount} runtime src files + ${bundledEsmSrcCount} bundled ESM src modules (raw src/ tree withheld).`);

// 3b. Prune any orphaned Vite chunk-*.js files or stale root CSS duplicates not reachable from dist/*.html
function pruneOrphanedDistArtifacts() {
  const distEntries = fs.readdirSync(distDir);
  const visitedJs = new Set();
  const reachableChunks = new Set();
  const queue = [];

  for (const htmlName of distHtmlFiles) {
    const htmlText = fs.readFileSync(path.join(distDir, htmlName), 'utf8');
    const jsRefRe = /(?:src|href)=["'](?:\.?\/)?([^"'?#]+\.js)(?:[?#][^"']*)?["']/gi;
    let match;
    while ((match = jsRefRe.exec(htmlText)) !== null) {
      if (!/^https?:\/\//i.test(match[1])) queue.push(match[1]);
    }
    const inlineChunkRe = /chunk-[A-Za-z0-9_.-]+\.js/g;
    while ((match = inlineChunkRe.exec(htmlText)) !== null) {
      queue.push(match[0]);
    }
  }

  while (queue.length > 0) {
    const relJs = queue.shift();
    if (visitedJs.has(relJs)) continue;
    visitedJs.add(relJs);
    const fullJsPath = path.join(distDir, relJs);
    if (!fs.existsSync(fullJsPath) || fs.statSync(fullJsPath).isDirectory()) continue;
    const baseName = path.basename(relJs);
    if (baseName.startsWith('chunk-') && baseName.endsWith('.js')) {
      reachableChunks.add(baseName);
    }
    const jsText = fs.readFileSync(fullJsPath, 'utf8');
    const chunkMatches = jsText.match(/chunk-[A-Za-z0-9_.-]+\.js/g) || [];
    for (const chunkName of chunkMatches) {
      if (!visitedJs.has(chunkName)) queue.push(chunkName);
    }
  }

  let prunedChunks = 0;
  let prunedBytes = 0;
  for (const entry of distEntries) {
    if (entry.startsWith('chunk-') && entry.endsWith('.js') && !reachableChunks.has(entry)) {
      const p = path.join(distDir, entry);
      try {
        prunedBytes += fs.statSync(p).size;
        fs.rmSync(p, { force: true });
        prunedChunks++;
      } catch (_) {}
    }
  }

  const allDistHtml = distHtmlFiles
    .map((h) => fs.readFileSync(path.join(distDir, h), 'utf8'))
    .join('\n');
  let prunedCss = 0;
  for (const entry of distEntries) {
    if (!entry.endsWith('.css')) continue;
    const existsInProjectRoot = fs.existsSync(path.resolve(entry));
    const existsInCssDir = fs.existsSync(path.resolve('css', entry));
    const referencedAtDistRoot =
      allDistHtml.includes(`./${entry}`) ||
      allDistHtml.includes(`"${entry}"`) ||
      allDistHtml.includes(`'${entry}'`);
    if (!existsInProjectRoot && existsInCssDir && !referencedAtDistRoot) {
      try {
        fs.rmSync(path.join(distDir, entry), { force: true });
        prunedCss++;
      } catch (_) {}
    }
  }

  if (prunedChunks > 0 || prunedCss > 0) {
    const freedMb = (prunedBytes / (1024 * 1024)).toFixed(2);
    console.log(`[prepare_dist.js] Pruned ${prunedChunks} orphaned chunk(s) (${freedMb} MB) and ${prunedCss} stale root CSS duplicate(s).`);
  }
}
pruneOrphanedDistArtifacts();

// 4. Stamp a unique per-deploy Build ID across version.json, sw.js, and entry HTMLs, then minify unbundled root JS
const buildId = `nex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
fs.writeFileSync(
  path.join(distDir, 'version.json'),
  JSON.stringify({ buildId, builtAt: new Date().toISOString() }, null, 2)
);

const distSwPath = path.join(distDir, 'sw.js');
if (fs.existsSync(distSwPath)) {
  let swText = fs.readFileSync(distSwPath, 'utf8');
  swText = swText.replace(/const CACHE_NAME\s*=\s*['"][^'"]+['"];/, `const CACHE_NAME = 'nexchat-${buildId}';`);
  swText = minifyJsCode(swText, false);
  swText = `/* BUILD_ID:${buildId} */\n` + swText;
  fs.writeFileSync(distSwPath, swText);
}

for (const jsName of ['auth.js', 'firebase-messaging-sw.js']) {
  const jsPath = path.join(distDir, jsName);
  if (fs.existsSync(jsPath)) {
    const raw = fs.readFileSync(jsPath, 'utf8');
    fs.writeFileSync(jsPath, minifyJsCode(raw, jsName === 'auth.js'));
  }
}

for (const htmlFile of ['chat.html', 'index.html']) {
  const htmlPath = path.join(distDir, htmlFile);
  if (fs.existsSync(htmlPath)) {
    const rawHtml = fs.readFileSync(htmlPath, 'utf8');
    if (rawHtml.includes('__NEX_BUILD_ID_TOKEN__')) {
      fs.writeFileSync(htmlPath, rawHtml.replace(/__NEX_BUILD_ID_TOKEN__/g, buildId));
    }
  }
}
console.log(`[prepare_dist.js] Stamped deployment buildId: ${buildId}`);
console.log('[prepare_dist.js] Successfully prepared dist output.');

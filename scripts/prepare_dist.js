import fs from 'fs';
import path from 'path';

const distDir = path.resolve('dist');
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

// Clean stale deep folders and legacy obsolete entry bundles in dist to prevent old artifacts from inflating bundle size
['src', 'assets'].forEach(f => {
  const p = path.join(distDir, f);
  if (fs.existsSync(p)) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {}
  }
});
const staleChat2Path = path.join(distDir, 'chat2.js');
if (fs.existsSync(staleChat2Path)) {
  try {
    fs.rmSync(staleChat2Path, { force: true });
    console.log('[prepare_dist.js] Removed stale legacy dist/chat2.js');
  } catch (_) {}
}
const staleAuthPath = path.join(distDir, 'auth.js');
if (fs.existsSync(staleAuthPath)) {
  try {
    fs.rmSync(staleAuthPath, { force: true });
    console.log('[prepare_dist.js] Removed stale dist/auth.js for fresh copy');
  } catch (_) {}
}

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    const base = path.basename(src);
    if (['Builds', 'node_modules', '.git', 'dist-apk', 'android', 'Scenes', 'Scripts', 'Resources', 'WebGLTemplates', 'languages', 'native'].includes(base)) return;
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      copyRecursive(path.join(src, child), path.join(dest, child));
    }
  } else {
    const ext = path.extname(src).toLowerCase();
    if (['.exe', '.dll', '.pdb', '.so', '.dylib', '.lib', '.meta', '.cs', '.unity'].includes(ext)) return;
    if (path.basename(src).includes('NormalDX') || path.basename(src).includes('Displacement')) return;
    if (stat.size > 8 * 1024 * 1024) return; // Skip files over 8MB to protect Vercel deploy limits
    fs.copyFileSync(src, dest);
  }
}

// Copy root static folders
const folders = ['public', 'assets', 'src', 'favicons', 'js', 'css', 'styles', 'Canada'];
for (const folder of folders) {
  const srcPath = path.resolve(folder);
  if (fs.existsSync(srcPath)) {
    if (folder === 'public') {
      // Copy contents of public directly into dist
      for (const child of fs.readdirSync(srcPath)) {
        copyRecursive(path.join(srcPath, child), path.join(distDir, child));
      }
    } else {
      copyRecursive(srcPath, path.join(distDir, folder));
    }
    console.log(`[prepare_dist.js] Synced folder: ${folder}`);
  }
}

// Copy root web files (e.g. sw.js, robots.txt, sitemap.xml) missed by Vite bundler
const rootFileExtensions = ['.js', '.css', '.json', '.svg', '.ico', '.png', '.jpg', '.webp', '.html'];
const sensitiveFiles = [
  'NEXCHAT_API_KEYS_FOR_DEVELOPER.txt', 'FIREBASE-SECURITY-RULES.txt', 'FIREBASE-STORAGE-RULES.txt',
  'REALTIME-DATABASE-RULES.txt', 'AI_NEXT_TASKS.txt', 'NEXCHAT_BUG_HUNT_REPORT.txt', 'swarm-report.txt',
  'tunnel_url.txt', 'email-config.json', 'email-config.example.json', 'config.json', 'package.json',
  'package-lock.json', 'vercel.json', 'firebase.json', 'firebase.secondary.json', 'firestore.indexes.json',
  'firestore2.indexes.json', 'tsconfig.json', 'middleware.js', 'cors.json', 'firebase-storage-cors.json'
];
const allowedExtraFiles = ['robots.txt', 'sitemap.xml'];

const rootFiles = fs.readdirSync('.').filter(file => {
  if (sensitiveFiles.includes(file) || file.startsWith('.')) return false;
  if (allowedExtraFiles.includes(file)) return true;
  const ext = path.extname(file).toLowerCase();
  return rootFileExtensions.includes(ext) && file !== 'vite.config.js' && file !== 'chat2.js';
});

const forceOverwriteRootFiles = ['admin-dashboard.html'];
for (const file of rootFiles) {
  const destPath = path.join(distDir, file);
  // Never overwrite any JS file that Vite already built into dist
  if (file.endsWith('.js') && fs.existsSync(destPath)) {
    console.log(`[prepare_dist.js] Preserving Vite-compiled JS bundle: ${file}`);
    continue;
  }
  const shouldOverwrite = forceOverwriteRootFiles.some(prefix => file.includes(prefix));
  if (shouldOverwrite || !fs.existsSync(destPath)) {
    fs.copyFileSync(path.resolve(file), destPath);
    console.log(`[prepare_dist.js] Synced root asset: ${file}`);
  }
}

// Stamp a unique per-deploy Build ID across version.json, sw.js, and entry HTMLs so real users auto-refresh on deploy
const buildId = `nex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
fs.writeFileSync(
  path.join(distDir, 'version.json'),
  JSON.stringify({ buildId, builtAt: new Date().toISOString() }, null, 2)
);

const distSwPath = path.join(distDir, 'sw.js');
if (fs.existsSync(distSwPath)) {
  let swText = fs.readFileSync(distSwPath, 'utf8');
  swText = swText.replace(/const CACHE_NAME\s*=\s*['"][^'"]+['"];/, `const CACHE_NAME = 'nexchat-${buildId}';`);
  swText = `/* BUILD_ID:${buildId} */\n` + swText;
  fs.writeFileSync(distSwPath, swText);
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

import { defineConfig } from 'vite'
import { resolve } from 'path'
import { readdirSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const excludeFromVite = ['admin-dashboard.html'];
const htmlFiles = readdirSync(rootDir).filter(file => file.endsWith('.html') && !excludeFromVite.some(ex => file.includes(ex)))
const input = htmlFiles.reduce((entries, file) => {
  const name = file === 'index.html' ? 'index' : file.replace(/\.html$/, '')
  entries[name] = resolve(rootDir, file).replace(/\\/g, '/')
  return entries
}, {})

/**
 * Vite Dev Server Middleware Plugin
 * Directly executes /api/upload.js and /api/serve-blob.js during local development (npm run dev)
 * so that POST requests to /api/upload return 200 with live Vercel Blob URLs instead of static 405 Method Not Allowed.
 */
function vercelApiDevPlugin() {
  const DEV_API_ROUTES = [
    { prefix: '/api/vault', module: './api/_vault.js', parseBody: true },
    { prefix: '/api/telegram-stickers', module: './api/_telegram-stickers.js', parseBody: false },
    { prefix: '/api/upload', module: './api/upload.js', parseBody: false },
    { prefix: '/api/serve-blob', module: './api/serve-blob.js', parseBody: false },
    { prefix: '/api/reels', module: './api/reels.js', parseBody: true },
    { prefix: '/api/send-email-alert', module: './api/send-email-alert.js', parseBody: true },
    { prefix: '/api/test-email', module: './api/send-email-alert.js', parseBody: true },
    { prefix: '/api/imagekit-auth', module: './api/imagekit-auth.js', parseBody: false },
    { prefix: '/api/transcribe', module: './api/transcribe.js', parseBody: true },
    { prefix: '/api/chat', module: './api/chat.js', parseBody: true },
    { prefix: '/api/ai', module: './api/chat.js', parseBody: true },
    { prefix: '/api/gemini', module: './api/chat.js', parseBody: true, defaultQuery: { mode: 'gemini' } },
    { prefix: '/api/translate', module: './api/chat.js', parseBody: true, defaultQuery: { mode: 'translate' } },
    { prefix: '/api/summarize', module: './api/chat.js', parseBody: true, defaultQuery: { mode: 'summarize' } },
    { prefix: '/api/tts', module: './api/chat.js', parseBody: true, defaultQuery: { mode: 'tts' } },
    { prefix: '/api/heal', module: './api/heal.js', parseBody: true },
    { prefix: '/api/auto-heal', module: './api/heal.js', parseBody: true },
    { prefix: '/api/cloud-defense', module: './api/heal.js', parseBody: true, defaultQuery: { mode: 'cloud-defense' } },
    { prefix: '/api/notify', module: './api/heal.js', parseBody: true, defaultQuery: { mode: 'notify' } },
    { prefix: '/api/livekit-token', module: './api/heal.js', parseBody: true, defaultQuery: { mode: 'livekit-token' } },
    { prefix: '/api/health', module: './api/health.js', parseBody: false },
    { prefix: '/api/geo-lookup', module: './api/health.js', parseBody: false, defaultQuery: { mode: 'geo' } },
    { prefix: '/api/cdn-ping', module: './api/health.js', parseBody: false, defaultQuery: { mode: 'cdn-ping' } },
    { prefix: '/api/email-status', module: './api/health.js', parseBody: false, defaultQuery: { mode: 'email-status' } },
    { prefix: '/api/register-guard', module: './api/health.js', parseBody: true, defaultQuery: { mode: 'register-guard' } },
  ];

  const handleApi = async (req, res, next) => {
    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0];
    const route = DEV_API_ROUTES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
    if (!route) {
      return next();
    }

    try {
      const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
      req.query = { ...(route.defaultQuery || {}), ...Object.fromEntries(parsedUrl.searchParams.entries()) };
      if (!res.status) {
        res.status = function(code) {
          this.statusCode = code;
          return this;
        };
      }
      if (!res.json) {
        res.json = function(data) {
          this.setHeader('Content-Type', 'application/json');
          this.end(JSON.stringify(data));
          return this;
        };
      }
      if (!res.send) {
        res.send = function(data) {
          this.end(data);
          return this;
        };
      }
      if (route.parseBody && !req.body && (req.method === 'POST' || req.method === 'PUT')) {
        const buffers = [];
        for await (const chunk of req) {
          buffers.push(chunk);
        }
        const rawBody = Buffer.concat(buffers).toString();
        req.rawBody = rawBody;
        try { req.body = rawBody ? JSON.parse(rawBody) : {}; } catch (_) { req.body = {}; }
      }
      const { default: routeHandler } = await import(/* @vite-ignore */ route.module);
      await routeHandler(req, res);
    } catch (err) {
      console.error(`[Vite Dev API] ${route.prefix} error:`, err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: err.message }));
    }
  };

  const handleCleanReelsRewrite = (req, _res, next) => {
    const rawUrl = req.url || '';
    const qIndex = rawUrl.indexOf('?');
    const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
    const query = qIndex >= 0 ? rawUrl.slice(qIndex) : '';
    if (pathname === '/reels' || pathname === '/reels/') {
      req.url = `/reels.html${query}`;
    }
    next();
  };

  return {
    name: 'vercel-api-dev-middleware',
    configureServer(server) {
      server.middlewares.use(handleCleanReelsRewrite);
      server.middlewares.use(handleApi);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleCleanReelsRewrite);
      server.middlewares.use(handleApi);
    }
  };
}

function resolveManualChunk(id) {
  const normalized = id.replace(/\\/g, '/');
  if (normalized.includes('/node_modules/')) {
    if (normalized.includes('/firebase/') || normalized.includes('/@firebase/')) {
      return 'vendor-firebase';
    }
    if (normalized.includes('/livekit-client/') || normalized.includes('/@livekit/')) {
      return 'vendor-livekit';
    }
    if (normalized.includes('/lucide-react/') || normalized.includes('/lucide/')) {
      return 'vendor-lucide';
    }
    if (normalized.includes('/react/') || normalized.includes('/react-dom/') || normalized.includes('/scheduler/')) {
      return 'vendor-react';
    }
    if (normalized.includes('/three/') || normalized.includes('/gsap/') || normalized.includes('/framer-motion/')) {
      return 'vendor-motion';
    }
    if (normalized.includes('/@supabase/')) {
      return 'vendor-supabase';
    }
    if (
      normalized.includes('/lenis/') ||
      normalized.includes('/idb/') ||
      normalized.includes('/qrcode/') ||
      normalized.includes('/zustand/') ||
      normalized.includes('/clsx/') ||
      normalized.includes('/tailwind-merge/')
    ) {
      return 'vendor-utils';
    }
    return 'vendor';
  }
  if (
    normalized.includes('/src/js/media-upload.js') ||
    normalized.includes('/src/js/imagekit-vault.js') ||
    normalized.includes('/src/js/storage-api-client.js') ||
    normalized.includes('/src/js/nex-public-links.js')
  ) {
    return 'chunk-media-shared';
  }
  if (normalized.includes('/src/js/global-drop-engine.js') || normalized.includes('/src/js/global-drop-studio.js')) {
    return 'chunk-global-drop';
  }
  if (normalized.includes('/src/features/group/')) {
    return 'chunk-group-chat';
  }
  if (normalized.includes('/chronex-ai-service.js') || normalized.includes('/src/js/chronex-')) {
    return 'chunk-chronex';
  }
  if (normalized.includes('/js/cyber-features-suite.js')) {
    return 'chunk-cyber-suite';
  }
  if (normalized.endsWith('/chat2.js')) {
    return 'chunk-chat-secondary';
  }
  if (
    normalized.includes('/src/js/cyber-') ||
    normalized.includes('/src/js/quantum-') ||
    normalized.includes('/src/js/stealth-')
  ) {
    return 'chunk-cyber-quantum';
  }
  if (normalized.includes('/src/js/supabase-') || normalized.includes('/src/js/livekit-call.js')) {
    return 'chunk-realtime-media';
  }
  if (
    normalized.includes('/src/js/nex-cache-engine.js') ||
    normalized.includes('/src/js/nex-crypto-master-vault.js') ||
    normalized.includes('/src/js/nex-rust-physics.js') ||
    normalized.includes('/src/js/nex-native-core.js') ||
    normalized.includes('/src/js/nex-battery-lifecycle.js') ||
    normalized.includes('/src/js/nex-photo-preview-cache.js')
  ) {
    return 'chunk-nex-core';
  }
  if (normalized.includes('/src/js/i18n.js')) {
    return 'chunk-i18n';
  }
  return undefined;
}

export default defineConfig({
  resolve: {
    alias: {
      'lenis': resolve(rootDir, 'src/js/lenis-esm.js')
    }
  },
  root: '.',
  base: './',
  plugins: [
    vercelApiDevPlugin(),
    {
      name: 'nex-prioritize-lcp-assets',
      transformIndexHtml: {
        order: 'post',
        handler(html, ctx) {
          if (!ctx || !String(ctx.path || '').endsWith('chat.html')) return html;
          let out = html.replace(
            /(<link\s+rel=["']preload["'][^>]*\bhref=["'])\.\/chatlist-futuristic-bg\.webp(["'])/i,
            '$1/assets/images/chatlist-futuristic-bg.webp$2'
          );
          const modTagMatch = out.match(/<script type="module"[^>]*src=["']\.\/chat\.js["'][^>]*><\/script>\s*/i);
          if (modTagMatch) {
            let tag = modTagMatch[0].trim();
            if (!/\bfetchpriority=/i.test(tag)) {
              tag = tag.replace('<script type="module"', '<script type="module" fetchpriority="low"');
            }
            out = out.replace(modTagMatch[0], '');
            out = out.replace('</head>', `  ${tag}\n</head>`);
          }
          return out;
        }
      },
      async closeBundle() {
        try {
          const { existsSync, readFileSync, writeFileSync } = await import('node:fs');
          const { join } = await import('node:path');
          const htmlPath = join(process.cwd(), 'dist', 'chat.html');
          if (existsSync(htmlPath)) {
            const raw = readFileSync(htmlPath, 'utf8');
            const fixed = raw.replace(
              /(<link\s+rel=["']preload["'][^>]*\bhref=["'])\.\/chatlist-futuristic-bg\.webp(["'])/i,
              '$1/assets/images/chatlist-futuristic-bg.webp$2'
            );
            if (fixed !== raw) writeFileSync(htmlPath, fixed, 'utf8');
          }
        } catch (_) {}
      }
    }
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    modulePreload: false,
    // Prevent Vite from base64-inlining CSS (e.g. css/shredder-core.css) as data: URIs blocked by style-src CSP
    assetsInlineLimit: 0,
    sourcemap: false,
    reportCompressedSize: false,
    minify: 'esbuild',
    rollupOptions: {
      input,
      treeshake: {
        moduleSideEffects: (id) => (id.replace(/\\/g, '/').includes('/node_modules/lenis/') ? true : null)
      },
      output: {
        manualChunks: resolveManualChunk,
        entryFileNames: '[name].js',
        // Keep chunk files in dist root (not dist/src or dist/assets, which scripts/prepare_dist.js cleans)
        chunkFileNames: 'chunk-[name]-[hash].js',
        assetFileNames: '[name].[ext]'
      }
    }
  },
  server: {
    port: 5173,
    host: true,
    strictPort: false
  }
})

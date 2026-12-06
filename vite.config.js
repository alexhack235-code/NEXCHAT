import { defineConfig } from 'vite'
import { resolve } from 'path'
import { readdirSync } from 'fs'
import { fileURLToPath } from 'url'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const excludeFromVite = ['dom.html', 'admin-dashboard.html'];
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
  const handleApi = async (req, res, next) => {
    const rawUrl = req.url || '';
    if (rawUrl.startsWith('/api/vault')) {
      try {
        const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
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
        if (!req.body && (req.method === 'POST' || req.method === 'PUT')) {
          const buffers = [];
          for await (const chunk of req) {
            buffers.push(chunk);
          }
          const rawBody = Buffer.concat(buffers).toString();
          try { req.body = JSON.parse(rawBody); } catch (_) { req.body = {}; }
        }
        const vaultMod = './api/_vault.js';
        const { default: vaultHandler } = await import(/* @vite-ignore */ vaultMod);
        await vaultHandler(req, res);
      } catch (err) {
        console.error('[Vite Dev API] /api/vault error:', err);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (rawUrl.startsWith('/api/telegram-stickers')) {
      try {
        const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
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
        const tgMod = './api/_telegram-stickers.js';
        const { default: tgHandler } = await import(/* @vite-ignore */ tgMod);
        await tgHandler(req, res);
      } catch (err) {
        console.error('[Vite Dev API] /api/telegram-stickers error:', err);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (rawUrl.startsWith('/api/upload')) {
      try {
        const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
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
        const uploadMod = './api/upload.js'; const { default: uploadHandler } = await import(/* @vite-ignore */ uploadMod);
        await uploadHandler(req, res);
      } catch (err) {
        console.error('[Vite Dev API] /api/upload error:', err);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (rawUrl.startsWith('/api/serve-blob')) {
      try {
        const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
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
        const serveBlobMod = './api/serve-blob.js'; const { default: serveBlobHandler } = await import(/* @vite-ignore */ serveBlobMod);
        await serveBlobHandler(req, res);
      } catch (err) {
        console.error('[Vite Dev API] /api/serve-blob error:', err);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (rawUrl.startsWith('/api/reels')) {
      try {
        const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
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
        if (!req.body && (req.method === 'POST' || req.method === 'PUT')) {
          const buffers = [];
          for await (const chunk of req) {
            buffers.push(chunk);
          }
          const rawBody = Buffer.concat(buffers).toString();
          try { req.body = JSON.parse(rawBody); } catch (_) { req.body = {}; }
        }
        const reelsMod = './api/reels.js'; const { default: reelsHandler } = await import(/* @vite-ignore */ reelsMod);
        await reelsHandler(req, res);
      } catch (err) {
        console.error('[Vite Dev API] /api/reels error:', err);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (rawUrl.startsWith('/api/send-email-alert')) {
      try {
        const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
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
        if (!req.body && (req.method === 'POST' || req.method === 'PUT')) {
          const buffers = [];
          for await (const chunk of req) {
            buffers.push(chunk);
          }
          const rawBody = Buffer.concat(buffers).toString();
          try { req.body = JSON.parse(rawBody); } catch (_) { req.body = {}; }
        }
        const emailAlertMod = './api/send-email-alert.js'; const { default: emailAlertHandler } = await import(/* @vite-ignore */ emailAlertMod);
        await emailAlertHandler(req, res);
      } catch (err) {
        console.error('[Vite Dev API] /api/send-email-alert error:', err);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    next();
  };

  return {
    name: 'vercel-api-dev-middleware',
    configureServer(server) {
      server.middlewares.use(handleApi);
    },
    configurePreviewServer(server) {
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
    vercelApiDevPlugin()
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    reportCompressedSize: false,
    minify: 'esbuild',
    rollupOptions: {
      input,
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

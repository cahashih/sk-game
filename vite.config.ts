import path from 'node:path';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * 1) Dev/Preview: serves an empty 200 OK /sdk.js stub so localhost never triggers 404 console errors.
 * 2) VK build (VITE_PLATFORM=vk): strips Yandex /sdk.js and adds VK OpenGraph metadata.
 */
function platformSdkPlugin(buildTarget: string): Plugin {
  const makeMiddleware =
    (isPreview: boolean) =>
    (
      req: { url?: string },
      res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: string) => void },
      next: () => void
    ) => {
      if ((req.url ?? '').split('?')[0] === '/sdk.js') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.end('// Localhost dev stub: SDK runs in local mock or ?platform=vk mode.\n');
        return;
      }
      if (isPreview && req.url?.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
      next();
    };

  return {
    name: 'multiplatform-sdk-html',
    configureServer(server) {
      server.middlewares.use(makeMiddleware(false));
    },
    configurePreviewServer(server) {
      server.middlewares.use(makeMiddleware(true));
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (ctx.server) return html;
        if (buildTarget === 'vk') {
          const stripped = html.replace(/\s*<script src="\/sdk\.js"><\/script>\s*/i, '\n    ');
          const ogTags = [
            '<meta property="og:type" content="website" />',
            '<meta property="og:title" content="Speed Skating Pro — Лёд и Секунды" />',
            '<meta property="og:description" content="Конькобежный симулятор по правилам ISU: овалы 333–500 м, реальные катки России и мира, карьера и дуэли с призраком друга." />',
            '<meta property="og:url" content="https://sk-game.pblaze.ru/" />',
            '<meta property="og:image" content="https://sk-game.pblaze.ru/vk-icon-256.png" />',
          ].join('\n    ');
          return stripped.replace('</head>', `    ${ogTags}\n  </head>`);
        }
        return html;
      },
    },
  };
}

export default defineConfig(({ command }) => {
  if (command === 'build') {
    process.env.NODE_ENV = 'production';
  }
  const rawPlatform = process.env.VITE_PLATFORM;
  const buildTarget =
    command === 'build' ? (rawPlatform === 'vk' ? 'vk' : 'yandex') : (rawPlatform ?? 'auto');
  const outDir = buildTarget === 'vk' ? 'dist-vk' : 'dist';

  return {
    base: './',
    define: {
      'import.meta.env.VITE_PLATFORM': JSON.stringify(buildTarget),
    },
    plugins: [react(), platformSdkPlugin(buildTarget)],
    resolve: {
      alias: {
        '@yandex-sdk': path.resolve(__dirname, 'packages/platform-sdk/src'),
      },
    },
    build: {
      outDir,
      assetsDir: 'assets',
      sourcemap: false,
      target: 'es2020',
      rollupOptions: {
        output: {
          banner: ({ name }) =>
            name === 'three-core'
              ? '/*! Base mesh: MakeHuman community, CC0 1.0\n' +
                readFileSync('node_modules/three/LICENSE', 'utf8') +
                '*/'
              : '',
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            if (norm.endsWith('/three/build/three.core.js')) return 'three-core';
            if (norm.includes('node_modules/three/')) return 'three';
            if (norm.includes('node_modules/@vkontakte')) return 'vk-bridge';
            if (norm.includes('node_modules')) return 'vendor';
            if (norm.includes('/src/locales/ru.json')) return 'locale-ru';
            if (norm.includes('/src/locales/en.json')) return 'locale-en';
            if (norm.includes('/src/locales/tr.json')) return 'locale-tr';
            return undefined;
          },
        },
      },
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: false,
      fs: {
        allow: [path.resolve(__dirname)],
      },
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8103',
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', (_err, _req, res) => {
              if ('writeHead' in res && typeof res.writeHead === 'function' && !res.headersSent) {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end('{"ok":false,"offline":true}');
              }
            });
          },
        },
        '/ws': {
          target: 'ws://127.0.0.1:8103',
          ws: true,
          changeOrigin: true,
        },
      },
    },
    preview: {
      host: '127.0.0.1',
      port: 5173,
    },
  };
});

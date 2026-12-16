/// <reference types="vitest/config" />
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const PLAYER_FILE = 'prototyle-player.js';
const playerPath = fileURLToPath(new URL('../../packages/runtime/dist/prototyle-player.js', import.meta.url));

/**
 * Ships the standalone prototype player (built by @prototyle/runtime) next to the app so
 * HTML export and offline downloads can inline it. Served by the dev server, emitted on build.
 */
function playerBundle(): Plugin {
  return {
    name: 'prototyle-player-bundle',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.split('?')[0]!.endsWith(`/${PLAYER_FILE}`) || !existsSync(playerPath)) return next();
        res.setHeader('content-type', 'text/javascript; charset=utf-8');
        res.end(readFileSync(playerPath));
      });
    },
    generateBundle() {
      if (!existsSync(playerPath)) {
        this.warn(`${PLAYER_FILE} not found; build @prototyle/runtime first to enable HTML export and offline downloads.`);
        return;
      }
      this.emitFile({ type: 'asset', fileName: PLAYER_FILE, source: readFileSync(playerPath) });
    },
  };
}

/** Writes the list of built files for the service worker to pre-cache, so the editor opens offline. */
function precacheManifest(): Plugin {
  return {
    name: 'prototyle-precache-manifest',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'precache-manifest.json');
      this.emitFile({ type: 'asset', fileName: 'precache-manifest.json', source: JSON.stringify({ version: Date.now(), files }) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  let base = env.VITE_BASE || '/';
  if (!base.endsWith('/')) base += '/';
  return {
    base,
    plugins: [react(), playerBundle(), precacheManifest()],
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 2000,
    },
    test: {
      environment: 'jsdom',
      include: ['test/**/*.test.{ts,tsx}'],
      setupFiles: ['test/setup.ts'],
      css: false,
    },
  };
});

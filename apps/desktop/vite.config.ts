import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')) as { version: string };
const runtimeDir = path.resolve(here, '../../packages/runtime');
const playerFile = path.join(runtimeDir, 'dist', 'prototyle-player.js');
const PLAYER_NAME = 'prototyle-player.js';

/**
 * Ship the standalone prototype player (packages/runtime/dist/prototyle-player.js) next to the
 * renderer so HTML export can embed it. Builds it on demand when it is missing.
 */
function playerBundle(): Plugin {
  const ensure = () => {
    if (!fs.existsSync(playerFile)) {
      execFileSync(process.execPath, [path.join(runtimeDir, 'scripts', 'build-standalone.mjs')], { stdio: 'inherit' });
    }
    return fs.readFileSync(playerFile);
  };
  return {
    name: 'prototyle-player-bundle',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || req.url.split('?')[0] !== `/${PLAYER_NAME}`) return next();
        res.setHeader('content-type', 'text/javascript; charset=utf-8');
        res.end(ensure());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: PLAYER_NAME, source: ensure() });
    },
  };
}

export default defineConfig({
  root: path.join(here, 'src/renderer'),
  base: './',
  plugins: [react(), playerBundle()],
  resolve: { dedupe: ['react', 'react-dom'] },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5174, strictPort: false, host: '127.0.0.1' },
  build: {
    outDir: path.join(here, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome130',
    sourcemap: false,
    chunkSizeWarningLimit: 4000,
  },
});

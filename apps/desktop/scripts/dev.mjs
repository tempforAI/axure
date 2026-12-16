// Development: Vite dev server for the renderer + esbuild watch for main/preload + Electron.
// Electron restarts whenever main or preload is rebuilt; the renderer hot-reloads through Vite.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { context } from 'esbuild';
import { createServer } from 'vite';
import electronPath from 'electron';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const server = await createServer({ configFile: path.join(root, 'vite.config.ts'), mode: 'development' });
await server.listen();
const address = server.resolvedUrls?.local?.[0];
if (!address) throw new Error('Vite did not report a local URL');
const devUrl = address.replace(/\/$/, '');
console.log(`[dev] renderer on ${devUrl}`);

let child = null;
let restarting = false;
let timer = null;

function startElectron() {
  child = spawn(String(electronPath), ['.', ...process.argv.slice(2)], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: devUrl, ELECTRON_ENABLE_LOGGING: '1' },
  });
  child.on('exit', (code) => {
    if (restarting) return;
    void shutdown(code ?? 0);
  });
}

function restartElectron() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!child) return startElectron();
    restarting = true;
    child.once('exit', () => {
      restarting = false;
      startElectron();
    });
    child.kill();
  }, 150);
}

async function shutdown(code) {
  for (const ctx of contexts) await ctx.dispose();
  await server.close();
  process.exit(code);
}

let firstBuilds = 0;
const reloadPlugin = {
  name: 'electron-restart',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length) return;
      if (firstBuilds < 2) {
        firstBuilds += 1;
        if (firstBuilds === 2) startElectron();
        return;
      }
      console.log('[dev] main/preload rebuilt, restarting Electron');
      restartElectron();
    });
  },
};

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  sourcemap: 'inline',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"development"' },
  plugins: [reloadPlugin],
};
const contexts = await Promise.all([
  context({ ...common, entryPoints: [path.join(root, 'src/main/index.ts')], outfile: path.join(root, 'dist-electron/main.cjs') }),
  context({ ...common, entryPoints: [path.join(root, 'src/preload/index.ts')], outfile: path.join(root, 'dist-electron/preload.cjs') }),
]);
await Promise.all(contexts.map((c) => c.watch()));

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

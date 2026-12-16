// Bundles the Electron main process and the preload script (CommonJS, Node platform).
// Usage: node scripts/build-main.mjs [--watch] [--dev]
import { build, context } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');
const dev = watch || process.argv.includes('--dev');

/** @type {import('esbuild').BuildOptions} */
const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  sourcemap: dev ? 'inline' : false,
  minify: !dev,
  legalComments: 'none',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production') },
};

const configs = [
  { ...common, entryPoints: [path.join(root, 'src/main/index.ts')], outfile: path.join(root, 'dist-electron/main.cjs') },
  { ...common, entryPoints: [path.join(root, 'src/preload/index.ts')], outfile: path.join(root, 'dist-electron/preload.cjs') },
];

if (watch) {
  for (const cfg of configs) {
    const ctx = await context(cfg);
    await ctx.watch();
  }
} else {
  await Promise.all(configs.map((cfg) => build(cfg)));
}

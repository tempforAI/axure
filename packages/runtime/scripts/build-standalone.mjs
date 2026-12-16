// Bundles src/standalone.ts into dist/prototyle-player.js (IIFE, minified).
// The editor fetches this file and passes its text to exportHtml / exportSingleHtml.
import { build } from 'esbuild';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outfile = path.join(root, 'dist', 'prototyle-player.js');

await mkdir(path.dirname(outfile), { recursive: true });
await build({
  entryPoints: [path.join(root, 'src', 'standalone.ts')],
  outfile,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2019', 'chrome80', 'firefox78', 'safari13'],
  minify: true,
  legalComments: 'none',
  sourcemap: false,
  // Export helpers (html-to-image, jspdf, jszip) are not part of the player bundle.
  external: ['html-to-image', 'jspdf', 'jszip'],
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});
const { size } = await stat(outfile);
console.log(`built ${path.relative(root, outfile)} (${(size / 1024).toFixed(1)} KiB)`);

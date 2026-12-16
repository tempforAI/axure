import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', migrate: 'src/db/migrate.ts' },
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  // Workspace packages ship TypeScript sources, so they are bundled into the server.
  noExternal: [/^@prototyle\//],
  publicDir: false,
  onSuccess: 'mkdir -p dist/migrations && cp src/db/migrations/*.sql dist/migrations/',
});

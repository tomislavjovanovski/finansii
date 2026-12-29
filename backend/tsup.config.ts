import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  // The shared contracts are TypeScript source inside this monorepo, so they are bundled in.
  noExternal: ['@finansii/shared'],
});

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // Shared root .env: only the proxy target is read here (never exposed to the browser bundle).
  const env = loadEnv(mode, fileURLToPath(new URL('..', import.meta.url)), '');
  const apiTarget = env['VITE_DEV_API_TARGET'] ?? 'http://localhost:4000';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: Number(env['VITE_PORT'] ?? 5173),
      strictPort: true,
      // Same-origin in development: the browser only ever talks to the Vite origin, so no CORS is needed.
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    build: { sourcemap: false },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      css: false,
    },
  };
});

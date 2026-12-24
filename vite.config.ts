import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** What the finished page may load and whom it may talk to: itself, YouTube's pictures for the covers, and YouTube's small player once I press play. */
const POLICY = {
  'default-src': "'none'",
  'script-src': "'self'",
  'style-src': "'self' 'unsafe-inline'",
  'font-src': "'self'",
  'img-src': "'self' data: blob: https://i.ytimg.com https://i.discogs.com https://img.discogs.com",
  'connect-src': "'self' https://i.ytimg.com",
  'frame-src': 'https://www.youtube-nocookie.com',
  'worker-src': "'self'",
  'manifest-src': "'self'",
  'base-uri': "'none'",
  'form-action': "'none'",
};
const policy = (): Plugin => ({
  name: 'policy', apply: 'build', // the dev server needs scripts inside the page
  transformIndexHtml: (html) => html.replace('<!-- policy -->', `<meta http-equiv="Content-Security-Policy" content="${Object.entries(POLICY).map((p) => p.join(' ')).join('; ')}" />`),
});

export default defineConfig({
  base: './', // works at any address, so also in a folder of a GitHub page
  plugins: [react(), policy()],
  resolve: { alias: { '@shared': at('./shared'), '@': at('./src') } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
  worker: { format: 'es' },
  server: { host: 'localhost', port: 5173 },
  test: { setupFiles: ['tests/setup.ts'], testTimeout: 30_000 }, // some check all 197 countries under every name
});

import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@shared': at('./shared'), '@': at('./src') } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { host: 'localhost', port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:4747' } },
});

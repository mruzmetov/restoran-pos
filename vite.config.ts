import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Frontend alohida yig'iladi (dist/), Worker esa uni "static assets" sifatida tarqatadi.
// Dev rejimida /api so'rovlari wrangler dev (8787) ga yo'naltiriladi.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2500 },
});

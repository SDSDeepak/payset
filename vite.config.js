import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev (`npm run dev`) Vite serves the UI on :5173 and proxies API calls to the Express server on :3000.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    proxy: { '/api': 'http://localhost:3000', '/landing': 'http://localhost:3000' },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
});

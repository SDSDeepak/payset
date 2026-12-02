import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev (`npm run dev`) Vite serves the UI on :5173 and proxies API calls to the Express server on :3000.
// `npm run build:pages` (mode "pages") makes a server-less build for
// GitHub Pages: relative paths, in-browser API, output in pages-dist/ with the landing page.
export default defineConfig(({ mode }) => {
  const isPages = mode === 'pages';
  return {
  base: isPages ? './' : '/',
  define: isPages ? { 'import.meta.env.VITE_STATIC': JSON.stringify('1') } : {},
  plugins: [react()],
  // Browser bundle of csv-parse (ships its own Buffer polyfill) for the in-browser parser.
  resolve: { alias: { 'csv-parse/sync': 'csv-parse/browser/esm/sync' } },
  server: {
    host: '0.0.0.0',
    proxy: { '/api': 'http://localhost:3000', '/landing': 'http://localhost:3000' },
  },
  build: { outDir: isPages ? 'pages-dist' : 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  };
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: '.',
  // Two pages: the dashboard, and /start, the public page an invite opens.
  build: { outDir: 'dist', rollupOptions: { input: { main: 'index.html', start: 'start.html' } } },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8787' },
  },
});

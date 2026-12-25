import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: {
    host: '0.0.0.0',
    proxy: {
      '/api': 'http://localhost:3111',
      '/media': 'http://localhost:3111',
    },
  },
});

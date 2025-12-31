import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    // Vite will replace these strings at build time
    'process.env.API_KEY': JSON.stringify(process.env.API_KEY || ''),
    'global': 'window', // Important shim for PeerJS in browser
  },
  server: {
    port: 3000,
  },
  build: {
    outDir: 'dist',
    target: 'esnext',
    sourcemap: false,
    minify: 'terser',
  },
});
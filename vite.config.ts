import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Relative paths, so the same build works at a site root and at username.github.io/majhi-vahi/
  base: './',
  server: {
    port: 5173,
    // Bill photos go to the small Node server, which holds the Claude API key.
    proxy: { '/api': 'http://localhost:8787' },
  },
});

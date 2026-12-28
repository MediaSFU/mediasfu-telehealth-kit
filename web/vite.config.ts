import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the kit server runs on :8787; the browser only ever talks to /api on this origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.KIT_WEB_PORT || 5173),
    proxy: { '/api': process.env.KIT_API_URL || 'http://localhost:8787' },
  },
});

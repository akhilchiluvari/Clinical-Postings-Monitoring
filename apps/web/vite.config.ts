import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  // MapLibre's worker is an ES module (loaded with { type: 'module' }).
  worker: { format: 'es' },
});

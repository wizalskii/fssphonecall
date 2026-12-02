import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Use the source directly, because the compiled version is CommonJS and Vite's dev server can't load it
    alias: { '@fssphone/shared': fileURLToPath(new URL('../shared/types/index.ts', import.meta.url)) },
  },
  server: {
    port: 5173,
    host: true
  }
});

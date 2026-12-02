import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts because the app and Vitest use different Vite versions
export default defineConfig({
  resolve: {
    alias: { '@fssphone/shared': new URL('../shared/types/index.ts', import.meta.url).pathname },
  },
  test: { include: ['src/**/*.test.ts'] },
});

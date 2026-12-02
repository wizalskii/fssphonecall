import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so tests don't load the React plugin or dev-server settings
export default defineConfig({
  resolve: {
    alias: { '@fssphone/shared': new URL('../shared/types/index.ts', import.meta.url).pathname },
  },
  test: { include: ['src/**/*.test.ts'] },
});

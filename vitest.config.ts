import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@yandex-sdk': path.resolve(__dirname, 'packages/platform-sdk/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['e2e-tests/**', 'node_modules/**', 'dist/**', 'dist-vk/**', 'release/**'],
    testTimeout: 15000,
  },
});

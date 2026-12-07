import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@yandex-sdk': path.resolve(__dirname, 'packages/platform-sdk/src'),
      '@app': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    environment: 'node',
    include: ['e2e-tests/**/*.e2e.test.ts'],
    exclude: ['tests/**', 'node_modules/**', 'dist/**', 'dist-vk/**', 'release/**'],
    testTimeout: 45_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    sequence: {
      concurrent: false,
    },
  },
});

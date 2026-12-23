import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3099',
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node dist/server/index.js',
    url: 'http://127.0.0.1:3099/api/v1/health',
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: '3099',
      DATA_DIR: './data-e2e',
    },
  },
});

import { defineConfig } from '@playwright/test';

const host = '127.0.0.1';
const port = 4321;
const baseURL = `http://${host}:${port}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.smoke.ts',
  use: { baseURL, browserName: 'chromium' },
  webServer: {
    command: `bun run preview --host ${host} --port ${port}`,
    url: baseURL,
  },
});

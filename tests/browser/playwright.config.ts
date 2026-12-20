import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.BA_BROWSER_TEST_PORT || 5174);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Invalid browser test port');
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: '.',
  outputDir: '../../.test-data/playwright',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    channel: process.env.BA_BROWSER_CHANNEL || undefined,
    viewport: { width: 1000, height: 700 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    env: { BA_TEST_CAPTURE_ONLY: '1' },
    command: `pnpm dev:web --port ${port}`,
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    url: baseURL,
    reuseExistingServer: !process.env.CI && !process.env.BA_BROWSER_TEST_PORT,
    timeout: 120000,
  },
});

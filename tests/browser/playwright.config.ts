import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.BA_BROWSER_TEST_PORT || 5174);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Invalid browser test port');
const baseURL = `http://127.0.0.1:${port}`;

const corners = [
  '**/*corners.spec.ts',
  '**/{radius-controls,recording-shapes,control-heights}.spec.ts',
];
const visual = ['**/{palette-hover,switch-geometry,switch-contrast,table-surfaces}.spec.ts'];
const replay = [
  '**/{match-*,archive-examples,loading-layout,heat-interactions,recovered-sortie}.spec.ts',
];

export default defineConfig({
  testDir: '.',
  outputDir: '../../.test-data/playwright',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  projects:
    process.env.BA_BROWSER_INVENTORY === '1'
      ? undefined
      : [
          { name: 'corners', testMatch: corners, retries: 0 },
          { name: 'visual', testMatch: visual },
          { name: 'replay', testMatch: replay },
          { name: 'interaction', testIgnore: [...corners, ...visual, ...replay] },
        ],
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

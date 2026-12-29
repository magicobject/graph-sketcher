import { defineConfig, devices } from '@playwright/test';
import { APP_PATH, TEST_PORT } from './scripts/test-server.ts';

const origin = `http://127.0.0.1:${TEST_PORT}`;

export default defineConfig({
  testDir: 'test/browser',
  // *.spec.ts, so that `node --test` (which runs *.test.ts) never picks these up.
  testMatch: '**/*.spec.ts',
  workers: 4,
  fullyParallel: true,
  forbidOnly: process.env['CI'] !== undefined,
  use: { baseURL: origin },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 760 } } },
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    // The iPhone's size and touch, in Chromium. Later packages add WebKit for the drag and keypad tests.
    { name: 'iphone-14', use: { ...devices['iPhone 14'], browserName: 'chromium' } },
  ],
  webServer: {
    command: 'node scripts/test-server.ts',
    url: `${origin}${APP_PATH}`,
    // A server already on the port could be serving another folder's dist/.
    reuseExistingServer: false,
  },
});

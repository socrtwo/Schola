import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * End-to-end tests run against the production build in dist/ (run
 * `npm run build` first), served the ways it is really deployed.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'web', testMatch: /.*\.web\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'phone', testMatch: /.*\.phone\.spec\.ts/,
      use: { ...devices['Pixel 7'] },
    },
    // Desktop app: no browser; Playwright drives Electron itself.
    { name: 'electron', testMatch: /.*\.electron\.spec\.ts/, fullyParallel: false, workers: 1 },
  ],
  webServer: {
    command: `node tests/e2e/static-server.mjs dist ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});

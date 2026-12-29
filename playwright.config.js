import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests', timeout: 30_000, fullyParallel: true,
  forbidOnly: !!process.env.CI, retries: 0, workers: process.env.CI ? 2 : 4,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4173', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run start', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI, stderr: 'ignore' },
  projects: [
    { name: 'relay', testMatch: '**/relay.spec.js' },
    { name: 'core', testMatch: '**/core.spec.js' },
    { name: 'chromium', testMatch: '**/ui.spec.js', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testMatch: '**/ui.spec.js', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: '**/ui.spec.js', use: { ...devices['Desktop Safari'] } },
    ...(process.env.MATCHDAY_CHROMIUM_PATH ? [{ name: 'chromium-installed', testMatch: '**/ui.spec.js', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath: process.env.MATCHDAY_CHROMIUM_PATH } } }] : []),
  ],
});

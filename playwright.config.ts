import { defineConfig, devices } from '@playwright/test';

try {
  process.loadEnvFile('.env');
} catch {
  // CI provides variables directly.
}

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];
if (!testDatabaseUrl)
  throw new Error('TEST_DATABASE_URL must be set to run E2E tests (see .env.example).');

// On platforms Playwright cannot download browsers for, point this at an installed Chrome/Chromium.
const chromePath = process.env['E2E_CHROME_PATH'];
const launchOptions = chromePath ? { executablePath: chromePath } : {};

// Dedicated ports so E2E never collides with a running dev server.
const API_PORT = 4100;
const WEB_PORT = 5174;
const WEB_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions,
    // The app defaults to Macedonian; the suite asserts the English reference text, so it starts in English.
    // language.spec.ts opts out to test the real default.
    storageState: {
      cookies: [],
      origins: [{ origin: WEB_URL, localStorage: [{ name: 'finansii-lang', value: 'en' }] }],
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /responsive\.spec\.ts/ },
  ],
  webServer: [
    {
      command: 'npm run dev -w backend',
      url: `http://localhost:${API_PORT}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: 'test',
        BACKEND_PORT: String(API_PORT),
        DATABASE_URL: testDatabaseUrl,
        SESSION_SECRET: 'e2e-session-secret-e2e-session-secret-1234',
        CORS_ORIGINS: WEB_URL,
        COOKIE_SECURE: 'false',
        REGISTRATION_MODE: 'open',
        RATE_LIMIT_AUTH_MAX: '10000',
        RATE_LIMIT_LOGIN_FAILURES_MAX: '10000',
        RATE_LIMIT_GENERAL_MAX: '100000',
      },
    },
    {
      // --bypass-lock lets E2E run next to a developer's own `npm run dev` (Vite 8 refuses a second dev server otherwise).
      command: 'npm run dev -w frontend -- --bypass-lock',
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_PORT: String(WEB_PORT), VITE_DEV_API_TARGET: `http://localhost:${API_PORT}` },
    },
  ],
});

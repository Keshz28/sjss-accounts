import { defineConfig, devices } from '@playwright/test';
// E2E_USE_REAL_DATABASE=1 runs against the DATABASE_URL in .env.local (a disposable Neon
// branch, never production). Otherwise a throwaway in-memory Postgres is started.
const real = process.env.E2E_USE_REAL_DATABASE === '1';
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60000,
  expect: { timeout: 15000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3210',
    trace: 'retain-on-failure',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: [
    ...(!real
      ? [
          {
            command: 'node tests/support/db-fixture.mjs',
            port: 54329,
            reuseExistingServer: false,
            timeout: 60000,
          },
        ]
      : []),
    {
      command: 'npx next dev -p 3210',
      url: 'http://127.0.0.1:3210/login',
      reuseExistingServer: false,
      timeout: 120000,
      env: {
        SJSS_E2E: '1',
        // Links in test emails must point at this test server, never the real site.
        APP_URL: 'http://127.0.0.1:3210',
        DEV_MAIL_FILE: '.e2e-outbox.jsonl',
        ALLOWED_SIGNUP_EMAILS: '',
        ...(!real
          ? {
              DATABASE_URL:
                'postgresql://postgres:postgres@127.0.0.1:54329/postgres?sslmode=disable',
              DATABASE_POOL_MAX: '1',
            }
          : {}),
      },
    },
  ],
});

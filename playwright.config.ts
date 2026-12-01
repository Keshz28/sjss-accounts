import { defineConfig, devices } from '@playwright/test';
const real = process.env.E2E_USE_REAL_SUPABASE === '1';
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
            command: 'node tests/support/supabase-fixture.mjs',
            url: 'http://127.0.0.1:54329/health',
            reuseExistingServer: false,
            timeout: 30000,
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
        NEXT_PUBLIC_SUPABASE_URL: real
          ? process.env.NEXT_PUBLIC_SUPABASE_URL!
          : 'http://127.0.0.1:54329',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: real
          ? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
          : 'test-publishable-key',
      },
    },
  ],
});

import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',

  /* Run tests sequentially — filter/sort state is shared on one page */
  fullyParallel: false,

  /* Fail CI builds if test.only is accidentally committed */
  forbidOnly: !!process.env.CI,

  /* Retry once locally (captures screenshot/trace); twice on CI */
  retries: process.env.CI ? 2 : 1,

  /* Single worker keeps tests ordered and avoids concurrent browser sessions */
  workers: 1,

  /* JSON (machine-readable for the dashboard) + HTML + terminal list */
  reporter: [
    ['json', { outputFile: 'dashboard/db/last-results.json' }],
    ['html',  { open: 'never', outputFolder: 'playwright-report' }],
    ['list'],
  ],

  /* 5-minute ceiling — guest checkout flow takes ~3-4 min on staging */
  timeout: 300_000,

  use: {
    baseURL: 'https://shoplcus-stagingstore.myshopify.com',

    /* Trace on first retry: open with `npx playwright show-trace` */
    trace: 'on-first-retry',

    /* Screenshot and video automatically saved on failure */
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',

    /* Generous timeouts for the slow staging environment */
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
  },

  projects: [

    // ── Desktop ─────────────────────────────────────────────────────────────
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { args: ['--disable-blink-features=AutomationControlled'] },
      },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },

    // ── Mobile ───────────────────────────────────────────────────────────────
    {
      name: 'mobile-iphone-15',
      use: { ...devices['iPhone 15'] },
    },
    {
      name: 'mobile-iphone-12',
      use: { ...devices['iPhone 12'] },
    },
    {
      name: 'mobile-pixel-7',
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'mobile-galaxy-s5',
      use: { ...devices['Galaxy S5'] },
    },
    {
      name: 'mobile-moto-g4',
      use: { ...devices['Moto G4'] },
    },

    // ── Tablet ───────────────────────────────────────────────────────────────
    {
      name: 'tablet-ipad-pro',
      use: { ...devices['iPad Pro 11'] },
    },
    {
      name: 'tablet-ipad-mini',
      use: { ...devices['iPad Mini'] },
    },
    {
      name: 'tablet-nexus-10',
      use: { ...devices['Nexus 10'] },
    },
  ],
});

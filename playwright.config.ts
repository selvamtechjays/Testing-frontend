import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

const REAL_BACKEND = [
  // Journey tests from the QA work item JOURNEYS-CORE: real sign-up, sign-in and task API.
  /e2e[\\/](auth|task)[\\/]/,
  /task-due-priority\.spec\.ts/,
  /task-notes\.spec\.ts/,
  /task-search\.spec\.ts/,
  /task-tags\.spec\.ts/,
  /task-tag-filter\.spec\.ts/,
  /task-manage-tags\.spec\.ts/,
];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: true,
    trace: 'on-first-retry',
  },
  projects: [
    // Signs in shared users A, B and C once; the backend limits sign-ups and sign-ins (DEC-303).
    { name: 'setup', testMatch: /shared-users\.setup\.ts/ },
    // Specs that call the real API share those users, so they run one at a time.
    {
      name: 'real-backend',
      testMatch: REAL_BACKEND,
      dependencies: ['setup'],
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium',
      testIgnore: [...REAL_BACKEND, /shared-users\.setup\.ts/],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

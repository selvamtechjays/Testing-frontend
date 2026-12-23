import { test, expect } from '../fixtures';

// case: TC-AUTH-015 v1 · P3 · negative
// source: JOURNEYS-CORE/R-007 (app: /signin alert)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-015] Signing in with both fields empty shows "Enter a username and password." and sends nothing',
  { tag: ['@regression'] },
  async ({ page }) => {
    const logins: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/auth/login')) logins.push(r.url());
    });
    await page.goto('/signin');
    await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue('');

    await test.step('1. Click "Sign in"', async () => {
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Enter a username and password.' }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/signin$/);
      expect(logins).toHaveLength(0);
    });
  },
);

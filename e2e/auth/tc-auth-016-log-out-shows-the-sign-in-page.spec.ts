import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';

// case: TC-AUTH-016 v1 · P1 · happy
// source: JOURNEYS-CORE/R-011 (test-map sign-in-and-sign-out AC-5)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-016] Log out shows the sign-in page',
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    await signInAsEmptyUser(context);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();

    await test.step('1. Click "Log out"', async () => {
      await page.getByRole('button', { name: 'Log out' }).click();
      await expect(page).toHaveURL(/\/signin$/);
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(0);
    });
  },
);

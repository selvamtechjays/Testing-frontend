import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm } from '../fixtures/journeys';

// case: TC-AUTH-017 v1 · P0 · security
// source: JOURNEYS-CORE/R-012 (test-map sign-in-and-sign-out AC-1, e2e row)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-017] After log out, Back does not show the task list',
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    // History as a user has it: the sign-in page first, then the list. A first page with no
    // history would make Back leave the app, which proves nothing about the list.
    await page.goto('/signin');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');

    await test.step('1. Click "Log out"', async () => {
      await page.getByRole('button', { name: 'Log out' }).click();
      await expect(page).toHaveURL(/\/signin$/);
    });
    await test.step('2. Press the browser Back button', async () => {
      await page.goBack();
      await expect(page).toHaveURL(/\/signin$/);
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await expect(page.getByText('Buy milk')).toHaveCount(0);
    });
  },
);

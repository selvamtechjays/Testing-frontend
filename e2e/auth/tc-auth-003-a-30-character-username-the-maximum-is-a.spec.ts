import { test, expect } from '../fixtures';
import { generatedPassword, uniqueUsername } from '../fixtures/journeys';

// case: TC-AUTH-003 v1 · P3 · boundary
// source: JOURNEYS-CORE/R-001 (app: /register hint)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-003] A 30-character username (the maximum) is accepted at sign-up',
  { tag: ['@regression'] },
  async ({ page }) => {
    // Creates one account per run (DEC-303 allows 5 sign-ups an hour per address).
    const username = uniqueUsername('e2e').padEnd(30, 'x');
    await page.goto('/register');

    await test.step('1. Enter a 30-character username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(username);
      expect(username).toHaveLength(30);
    });
    await test.step('2. Enter a password', async () => {
      const password = page.getByLabel('Password');
      const value = generatedPassword();
      await password.fill(value);
      await expect(password).toHaveAttribute('type', 'password');
      await expect(password).toHaveValue(value);
    });
    await test.step('3. Click "Create account"', async () => {
      await page.getByRole('button', { name: 'Create account' }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  },
);

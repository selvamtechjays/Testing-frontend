import { test, expect } from '../fixtures';
import { generatedPassword, uniqueUsername } from '../fixtures/journeys';

// case: TC-AUTH-008 v1 · P2 · boundary
// source: JOURNEYS-CORE/R-004 (test-map account-registration AC-4)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-008] A 7-character password shows "Password must be at least 8 characters."',
  { tag: ['@regression'] },
  async ({ page }) => {
    const registers: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/auth/register')) registers.push(r.url());
    });
    await page.goto('/register');
    const username = uniqueUsername('e2e_pw7');
    const passwordValue = generatedPassword().slice(0, 7);

    await test.step('1. Enter a new username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(username);
    });
    await test.step('2. Enter a 7-character password', async () => {
      await page.getByLabel('Password').fill(passwordValue);
      await expect(page.getByLabel('Password')).toHaveValue(passwordValue);
    });
    await test.step('3. Click "Create account"', async () => {
      await page.getByRole('button', { name: 'Create account' }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Password must be at least 8 characters.' }),
      ).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Password' })).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      await expect(page).toHaveURL(/\/register$/);
      expect(registers).toHaveLength(0);
    });
  },
);

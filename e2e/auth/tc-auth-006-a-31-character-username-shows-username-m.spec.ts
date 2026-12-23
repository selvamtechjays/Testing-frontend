import { test, expect } from '../fixtures';
import { generatedPassword, uniqueUsername } from '../fixtures/journeys';

// case: TC-AUTH-006 v1 · P2 · boundary
// source: JOURNEYS-CORE/R-002 (test-map account-registration AC-6)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-006] A 31-character username shows "Username must be 3 to 30 characters."',
  { tag: ['@regression'] },
  async ({ page }) => {
    const registers: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/auth/register')) registers.push(r.url());
    });
    await page.goto('/register');
    const username = uniqueUsername('e2e').padEnd(31, 'x');
    const passwordValue = generatedPassword();

    await test.step('1. Enter a 31-character username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(username);
    });
    await test.step('2. Enter a password', async () => {
      await page.getByLabel('Password').fill(passwordValue);
      await expect(page.getByLabel('Password')).toHaveValue(passwordValue);
    });
    await test.step('3. Click "Create account"', async () => {
      await page.getByRole('button', { name: 'Create account' }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Username must be 3 to 30 characters.' }),
      ).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      await expect(page).toHaveURL(/\/register$/);
      expect(registers).toHaveLength(0);
    });
  },
);

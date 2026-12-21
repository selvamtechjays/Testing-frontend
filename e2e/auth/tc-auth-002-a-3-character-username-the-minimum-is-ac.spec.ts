import { test, expect } from '../fixtures';
import { randomBytes } from 'node:crypto';
import { generatedPassword } from '../fixtures/journeys';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

// case: TC-AUTH-002 v1 · P3 · boundary
// source: JOURNEYS-CORE/R-001 (app: /register hint)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-002] A 3-character username (the minimum) is accepted at sign-up',
  { tag: ['@regression'] },
  async ({ page }) => {
    // Creates one account per run (DEC-303 allows 5 sign-ups an hour per address).
    // Three random letters or digits (46,656 names) so a rerun does not meet an existing account.
    const username = [...randomBytes(3)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
    await page.goto('/register');

    await test.step('1. Enter a 3-character username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(username);
      expect(username).toHaveLength(3);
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

import { test, expect } from '../fixtures';
import { generatedPassword } from '../fixtures/journeys';
import { ensureSharedUser } from '../fixtures/sharedUsers';

// case: TC-AUTH-010 v1 · P1 · data-integrity
// source: JOURNEYS-CORE/R-006 (test-map account-registration AC-10, AC-11)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-010] Signing up with an existing username in different capitals is refused as taken',
  { tag: ['@regression'] },
  async ({ page }) => {
    // The existing user is shared user B: no new account is needed to own the name.
    const existing = await ensureSharedUser(test.info().project.use.baseURL as string, 'B');
    const username = existing.username.toUpperCase();
    expect(username).not.toBe(existing.username);
    await page.goto('/register');

    await test.step('1. Enter the same username in capitals', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(username);
    });
    await test.step('2. Enter a different password', async () => {
      await page.getByLabel('Password').fill(generatedPassword());
      await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password');
    });
    await test.step('3. Click "Create account"', async () => {
      const answer = page.waitForResponse((r) => r.url().endsWith('/api/auth/register'));
      await page.getByRole('button', { name: 'Create account' }).click();
      const status = (await answer).status();
      // Refused by the server (a 4xx), so no second account was created.
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: 'That username is already taken. Choose another.' }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/register$/);
    });
  },
);

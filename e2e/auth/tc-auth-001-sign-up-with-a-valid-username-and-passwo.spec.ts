import { test, expect } from '../fixtures';
import { generatedPassword, uniqueUsername } from '../fixtures/journeys';

// case: TC-AUTH-001 v1 · P1 · happy
// source: JOURNEYS-CORE/R-005 (test-map account-registration AC-1)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-001] Sign-up with a valid username and password signs in and shows the empty task list',
  { tag: ['@smoke', '@regression'] },
  async ({ page }) => {
    // A new account per run: this is the one smoke test that signs up (DEC-303 allows 5 an hour).
    const username = uniqueUsername('e2e_signup');
    await page.goto('/register');

    await test.step('1. Enter a new username in Username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(username);
    });
    await test.step('2. Enter a password in Password', async () => {
      const password = page.getByLabel('Password');
      await password.fill(generatedPassword());
      await expect(password).toHaveAttribute('type', 'password');
    });
    await test.step('3. Click "Create account"', async () => {
      await page.getByRole('button', { name: 'Create account' }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
      await expect(
        page.getByText('No tasks yet. Add your first task above.', { exact: true }),
      ).toBeVisible();
    });
  },
);

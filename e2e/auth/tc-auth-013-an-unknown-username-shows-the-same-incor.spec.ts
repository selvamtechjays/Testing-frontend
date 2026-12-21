import { test, expect } from '../fixtures';
import { generatedPassword, uniqueUsername } from '../fixtures/journeys';

// case: TC-AUTH-013 v1 · P1 · security
// source: JOURNEYS-CORE/R-008 (test-map sign-in-and-sign-out AC-6)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-013] An unknown username shows the same "Incorrect username or password." message',
  { tag: ['@regression'] },
  async ({ page }) => {
    const nobody = uniqueUsername('e2e_nobody');
    await page.goto('/signin');

    await test.step('1. Enter an unregistered username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(nobody);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(nobody);
    });
    await test.step('2. Enter a password', async () => {
      await page.getByLabel('Password').fill(generatedPassword());
      await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password');
    });
    await test.step('3. Click "Sign in"', async () => {
      await page.getByRole('button', { name: 'Sign in' }).click();
      // Exactly the wrong-password text, so the message does not reveal which usernames exist.
      await expect(page.getByRole('alert')).toHaveText('Incorrect username or password.');
      await expect(page).toHaveURL(/\/signin$/);
    });
  },
);

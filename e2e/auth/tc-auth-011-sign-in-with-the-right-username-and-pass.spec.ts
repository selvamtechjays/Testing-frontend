import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm } from '../fixtures/journeys';

// case: TC-AUTH-011 v1 · P1 · happy
// source: JOURNEYS-CORE/R-010 (test-map sign-in-and-sign-out AC-1)
// Runs against the real backend (real-backend project, one worker).

test(
  "[TC-AUTH-011] Sign-in with the right username and password opens the user's own task list",
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    // Precondition: a user with one task "Buy milk", then signed out.
    const user = await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    await context.clearCookies();
    await page.goto('/signin');

    await test.step('1. Enter the username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(user.username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(user.username);
    });
    await test.step('2. Enter the password', async () => {
      const password = page.getByLabel('Password');
      await password.fill(user.password);
      await expect(password).toHaveAttribute('type', 'password');
    });
    await test.step('3. Click "Sign in"', async () => {
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
      await expect(
        page.getByRole('list', { name: 'Your tasks' }).getByText('Buy milk', { exact: true }),
      ).toBeVisible();
    });
  },
);

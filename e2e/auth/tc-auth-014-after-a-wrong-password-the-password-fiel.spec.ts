import { test, expect } from '../fixtures';
import { ensureSharedUser } from '../fixtures/sharedUsers';
import { clearFailedSignIns } from '../fixtures/journeys';

// case: TC-AUTH-014 v1 · P3 · alternate
// source: JOURNEYS-CORE/R-009 (test-map sign-in-and-sign-out AC-6)
// Runs against the real backend (real-backend project, one worker).

// This test adds one failed sign-in for C; signing in with the right password afterwards clears the
// count (DEC-303: 5 failures per 15 minutes), so reruns never lock C out. In afterEach, a failed clean-up
// is reported next to the test's own result instead of replacing it.
let toClear: { username: string; password: string } | undefined;
test.afterEach(async () => {
  if (toClear) await clearFailedSignIns(test.info().project.use.baseURL as string, toClear);
  toClear = undefined;
});

test(
  '[TC-AUTH-014] After a wrong password the password field is empty and focused',
  { tag: ['@regression'] },
  async ({ page }) => {
    // Shared user C: failed sign-ins count per username (5 per 15 minutes), so each wrong-password test uses its own.
    const baseURL = test.info().project.use.baseURL as string;
    const user = await ensureSharedUser(baseURL, 'C');
    toClear = user;
    await page.goto('/signin');

    await test.step('1. Enter the username', async () => {
      await page.getByRole('textbox', { name: 'Username' }).fill(user.username);
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(user.username);
    });
    await test.step('2. Enter a wrong password', async () => {
      await page.getByLabel('Password').fill('wrong-password-1');
      await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password');
    });
    await test.step('3. Click "Sign in"', async () => {
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Incorrect username or password.' }),
      ).toBeVisible();
      await expect(page.getByLabel('Password')).toHaveValue('');
      await expect(page.getByLabel('Password')).toBeFocused();
      await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(user.username);
      // Postcondition: no session.
      expect((await page.context().request.get('/api/auth/me')).status()).toBe(401);
    });
  },
);

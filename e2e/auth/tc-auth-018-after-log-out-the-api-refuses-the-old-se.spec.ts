import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm } from '../fixtures/journeys';

// case: TC-AUTH-018 v1 · P0 · security
// source: JOURNEYS-CORE/R-013 (app: network after Log out)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-018] After log out, the API refuses the old session with 401',
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    // The session cookie before log out: the server must refuse it afterwards, not just the browser forget it.
    const oldSession = await context.cookies();
    expect(oldSession.length).toBeGreaterThan(0);

    await test.step('1. Click "Log out"', async () => {
      await page.getByRole('button', { name: 'Log out' }).click();
      await expect(page).toHaveURL(/\/signin$/);
      await context.addCookies(oldSession);
    });
    // context.request sends the browser's cookies, now the old session again.
    await test.step('2. Request GET /api/tasks from the same browser', async () => {
      expect((await context.request.get('/api/tasks')).status()).toBe(401);
    });
    await test.step('3. Request GET /api/auth/me from the same browser', async () => {
      expect((await context.request.get('/api/auth/me')).status()).toBe(401);
    });
  },
);

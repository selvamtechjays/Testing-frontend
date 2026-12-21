import { test, expect } from '../fixtures';

// case: TC-AUTH-019 v1 · P1 · role
// source: JOURNEYS-CORE/R-022 (app: goto / signed out)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-AUTH-019] A signed-out visit to / lands on the sign-in page',
  { tag: ['@regression'] },
  async ({ page, context }) => {
    expect(await context.cookies()).toHaveLength(0);

    await test.step('1. Open /', async () => {
      await page.goto('/');
      await expect(page).toHaveURL(/\/signin$/);
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Your tasks' })).toHaveCount(0);
    });
  },
);

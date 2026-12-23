import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm } from '../fixtures/journeys';

// case: TC-TASK-007 v1 · P1 · happy
// source: JOURNEYS-CORE/R-019 (test-map delete-task-with-undo AC-3)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-007] After 5 seconds the Undo message goes and the task stays deleted',
  { tag: ['@regression'] },
  async ({ page, context }) => {
    // The 5-second undo window runs on the page clock, so the test moves time instead of waiting.
    await page.clock.install();
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');

    await test.step('1. Click "Delete Buy milk"', async () => {
      await page.getByRole('button', { name: 'Delete Buy milk' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Task deleted' })).toBeVisible();
    });
    await test.step('2. Wait 6 seconds', async () => {
      const answer = page.waitForResponse(
        (r) => r.request().method() === 'DELETE' && /\/api\/tasks\/[^/?]+/.test(r.url()),
      );
      await page.clock.runFor(6_000);
      expect((await answer).ok()).toBe(true);
      await expect(page.getByRole('status').filter({ hasText: 'Task deleted' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
      await expect(page.getByText('Buy milk')).toHaveCount(0);
    });
  },
);

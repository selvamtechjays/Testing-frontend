import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm } from '../fixtures/journeys';

// case: TC-TASK-008 v1 · P1 · data-integrity
// source: JOURNEYS-CORE/R-020 (test-map delete-task-with-undo AC-6)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-008] A deleted task does not come back after a reload',
  { tag: ['@regression'] },
  async ({ page, context }) => {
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
    });
    await test.step('3. Reload the page', async () => {
      await page.reload();
      await expect(
        page.getByText('No tasks yet. Add your first task above.', { exact: true }),
      ).toBeVisible();
      await expect(page.getByText('Buy milk')).toHaveCount(0);
    });
  },
);

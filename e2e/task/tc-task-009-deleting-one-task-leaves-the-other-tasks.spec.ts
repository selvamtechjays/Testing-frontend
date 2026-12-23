import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm } from '../fixtures/journeys';

// case: TC-TASK-009 v1 · P1 · negative
// source: JOURNEYS-CORE/R-020 (test-map delete-task-with-undo AC-6)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-009] Deleting one task leaves the other tasks in place after a reload',
  { tag: ['@regression'] },
  async ({ page, context }) => {
    await page.clock.install();
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    await addTaskThroughForm(page, 'Call mum');
    const list = page.getByRole('list', { name: 'Your tasks' });

    await test.step('1. Click "Delete Buy milk"', async () => {
      await page.getByRole('button', { name: 'Delete Buy milk' }).click();
      await expect(list.getByText('Buy milk', { exact: true })).toHaveCount(0);
      await expect(list.getByText('Call mum', { exact: true })).toBeVisible();
    });
    await test.step('2. Wait 6 seconds, then reload', async () => {
      const answer = page.waitForResponse(
        (r) => r.request().method() === 'DELETE' && /\/api\/tasks\/[^/?]+/.test(r.url()),
      );
      await page.clock.runFor(6_000);
      expect((await answer).ok()).toBe(true);
      await page.reload();
      await expect(list.getByText('Call mum', { exact: true })).toBeVisible();
      await expect(page.getByText('Buy milk')).toHaveCount(0);
    });
  },
);

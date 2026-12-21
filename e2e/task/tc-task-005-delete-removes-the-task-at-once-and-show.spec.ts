import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm, watchTaskDeletes } from '../fixtures/journeys';

// case: TC-TASK-005 v1 · P1 · happy
// source: JOURNEYS-CORE/R-017 (test-map delete-task-with-undo AC-1)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-005] Delete removes the task at once and shows "Task deleted" with Undo',
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    const deletes = watchTaskDeletes(page);

    await test.step('1. Click "Delete Buy milk"', async () => {
      await page.getByRole('button', { name: 'Delete Buy milk' }).click();
      await expect(page.getByRole('list', { name: 'Your tasks' })).toHaveCount(0);
      await expect(page.getByText('Buy milk')).toHaveCount(0);
      const status = page.getByRole('status').filter({ hasText: 'Task deleted' });
      await expect(status).toBeVisible();
      await expect(status.getByRole('button', { name: 'Undo' })).toHaveCount(1);
      expect(deletes).toHaveLength(0);
    });
  },
);

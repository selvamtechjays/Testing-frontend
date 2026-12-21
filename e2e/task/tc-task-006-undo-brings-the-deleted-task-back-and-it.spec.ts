import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm, watchTaskDeletes } from '../fixtures/journeys';

// case: TC-TASK-006 v1 · P0 · data-integrity
// source: JOURNEYS-CORE/R-018 (test-map delete-task-with-undo AC-2)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-006] Undo brings the deleted task back and it survives a reload',
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    // The 5-second undo window runs on the page clock, so the test moves time instead of waiting.
    await page.clock.install();
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    const deletes = watchTaskDeletes(page);

    await test.step('1. Click "Delete Buy milk"', async () => {
      await page.getByRole('button', { name: 'Delete Buy milk' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Task deleted' })).toBeVisible();
    });
    await test.step('2. Click "Undo"', async () => {
      await page.getByRole('button', { name: 'Undo' }).click();
      const row = page.getByRole('listitem').filter({ hasText: 'Buy milk' });
      await expect(row).toBeVisible();
      await expect(row.getByText('Pending', { exact: true })).toBeVisible();
      expect(deletes).toHaveLength(0);
    });
    await test.step('3. Wait 6 seconds, then reload', async () => {
      await page.clock.runFor(6_000);
      expect(deletes).toHaveLength(0);
      await page.reload();
      await expect(
        page.getByRole('list', { name: 'Your tasks' }).getByText('Buy milk', { exact: true }),
      ).toBeVisible();
    });
  },
);

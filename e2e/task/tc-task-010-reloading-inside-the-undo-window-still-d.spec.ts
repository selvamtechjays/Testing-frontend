import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm, watchTaskDeletes } from '../fixtures/journeys';

// case: TC-TASK-010 v1 · P0 · error
// source: JOURNEYS-CORE/R-021 (test-map delete-task-with-undo AC-7)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-010] Reloading inside the undo window still deletes the task',
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    await page.clock.install();
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    const deletes = watchTaskDeletes(page);

    await test.step('1. Click "Delete Buy milk"', async () => {
      // Frozen from here: the undo window's own 5-second timer can never fire, so any DELETE comes from the reload.
      // Paused 1 s past the page's own time (pauseAt cannot go back, and the page clock keeps moving).
      // A bigger jump could fire the app's other timers; the add is already saved, and 1 s fires nothing.
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
      await page.getByRole('button', { name: 'Delete Buy milk' }).click();
      const toast = page.getByRole('status').filter({ hasText: 'Task deleted' });
      await expect(toast).toBeVisible();
      await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
      expect(deletes).toHaveLength(0);
    });
    await test.step('2. Reload the page within 2 seconds', async () => {
      await page.reload();
      // The DELETE goes out while the page unloads, where Playwright's request events cannot see it;
      // step 3 checks the server instead. With the clock frozen, only the reload can have deleted it.
      await page.clock.resume();
      await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
    });
    await test.step('3. Look at the list', async () => {
      await expect(
        page.getByText('No tasks yet. Add your first task above.', { exact: true }),
      ).toBeVisible();
      await expect(page.getByText('Buy milk')).toHaveCount(0);
      const tasks = await context.request.get('/api/tasks');
      expect(tasks.status()).toBe(200);
      const titles = ((await tasks.json()) as { tasks: { title: string }[] }).tasks.map(
        (t) => t.title,
      );
      expect(titles).not.toContain('Buy milk');
    });
  },
);

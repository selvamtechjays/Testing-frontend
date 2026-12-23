import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm, serverStatusOf, watchTaskSaves } from '../fixtures/journeys';

// case: TC-TASK-003 v1 · P1 · error
// source: JOURNEYS-CORE/R-015 (explore: a double click sent 2 PATCH requests)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-003] Two quick clicks on the checkbox leave the list and the server agreeing after a reload',
  { tag: ['@regression'] },
  async ({ page, context }) => {
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    const row = page
      .getByRole('list', { name: 'Your tasks' })
      .getByRole('listitem')
      .filter({ hasText: 'Buy milk' });
    const status = row.getByText(/^(Pending|Completed)$/);
    const saves = watchTaskSaves(page);
    let before = '';

    await test.step('1. Double-click the "Buy milk" checkbox', async () => {
      await row.getByRole('checkbox').dblclick();
      await expect(status).toHaveCount(1);
      // Settled means: both saves the double click sends (seen while exploring) went out and were answered.
      await expect.poll(() => saves.sent()).toBe(2);
      await expect.poll(() => saves.pending()).toBe(0);
      before = (await status.textContent()) ?? '';
      expect(['Pending', 'Completed']).toContain(before);
      // The list and the server agree before the reload.
      expect(await serverStatusOf(context.request, 'Buy milk')).toBe(before);
    });
    await test.step('2. Reload the page', async () => {
      await page.reload();
      await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
      await expect(status).toHaveText(before);
      expect(await serverStatusOf(context.request, 'Buy milk')).toBe(before);
    });
  },
);

import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm } from '../fixtures/journeys';

// case: TC-TASK-001 v1 · P1 · happy
// source: JOURNEYS-CORE/R-014 (test-map edit-and-complete-task AC-1)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-001] Ticking a task shows it as Completed',
  { tag: ['@smoke', '@regression'] },
  async ({ page, context }) => {
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    const row = page.getByRole('listitem').filter({ hasText: 'Buy milk' });

    await test.step('1. Tick "Mark Buy milk as completed"', async () => {
      await page.getByRole('checkbox', { name: 'Mark Buy milk as completed' }).click();
      await expect(row.getByText('Completed', { exact: true })).toBeVisible();
      await expect(
        page.getByRole('checkbox', { name: 'Mark Buy milk as not completed' }),
      ).toBeChecked();
      await expect(
        page.getByRole('list', { name: 'Your tasks' }).getByRole('listitem'),
      ).toHaveCount(1);
    });
  },
);

import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm, clickAndWaitForSave, serverStatusOf } from '../fixtures/journeys';

// case: TC-TASK-002 v1 · P1 · data-integrity
// source: JOURNEYS-CORE/R-015 (test-map edit-and-complete-task AC-1)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-002] A completed task is still Completed after a reload',
  { tag: ['@regression'] },
  async ({ page, context }) => {
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    const row = page
      .getByRole('list', { name: 'Your tasks' })
      .getByRole('listitem')
      .filter({ hasText: 'Buy milk' });

    await test.step('1. Tick "Mark Buy milk as completed"', async () => {
      // The screen changes before the save; the reload must not race it.
      await clickAndWaitForSave(
        page,
        page.getByRole('checkbox', { name: 'Mark Buy milk as completed' }),
      );
      await expect(row.getByText('Completed', { exact: true })).toBeVisible();
      expect(await serverStatusOf(context.request, 'Buy milk')).toBe('Completed');
    });
    await test.step('2. Reload the page', async () => {
      await page.reload();
      await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
      await expect(row.getByText('Completed', { exact: true })).toBeVisible();
      await expect(
        page.getByRole('checkbox', { name: 'Mark Buy milk as not completed' }),
      ).toBeChecked();
    });
  },
);

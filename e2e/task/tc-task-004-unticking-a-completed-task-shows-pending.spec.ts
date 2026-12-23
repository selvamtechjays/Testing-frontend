import { test, expect } from '../fixtures';
import { signInAsEmptyUser } from '../fixtures/sharedUsers';
import { addTaskThroughForm, clickAndWaitForSave, serverStatusOf } from '../fixtures/journeys';

// case: TC-TASK-004 v1 · P1 · alternate
// source: JOURNEYS-CORE/R-016 (app: / checkbox and status)
// Runs against the real backend (real-backend project, one worker).

test(
  '[TC-TASK-004] Unticking a completed task shows Pending, and Pending survives a reload',
  { tag: ['@regression'] },
  async ({ page, context }) => {
    await signInAsEmptyUser(context);
    await page.goto('/');
    await addTaskThroughForm(page, 'Buy milk');
    const row = page
      .getByRole('list', { name: 'Your tasks' })
      .getByRole('listitem')
      .filter({ hasText: 'Buy milk' });
    await clickAndWaitForSave(
      page,
      page.getByRole('checkbox', { name: 'Mark Buy milk as completed' }),
    );
    await expect(row.getByText('Completed', { exact: true })).toBeVisible();

    await test.step('1. Untick "Mark Buy milk as not completed"', async () => {
      await clickAndWaitForSave(
        page,
        page.getByRole('checkbox', { name: 'Mark Buy milk as not completed' }),
      );
      await expect(row.getByText('Pending', { exact: true })).toBeVisible();
      expect(await serverStatusOf(context.request, 'Buy milk')).toBe('Pending');
      await expect(
        page.getByRole('checkbox', { name: 'Mark Buy milk as completed' }),
      ).not.toBeChecked();
    });
    await test.step('2. Reload the page', async () => {
      await page.reload();
      await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
      await expect(row.getByText('Pending', { exact: true })).toBeVisible();
    });
  },
);

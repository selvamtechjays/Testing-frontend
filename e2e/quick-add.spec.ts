// tier: e2e
// requires: frontend-running (Playwright webServer builds and previews the app, proxying /api); backend-running (real API on :4000 started with AI_PROVIDER=fake, so no test reaches the real model, DEC-350); real-db
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

const PASSWORD = 'correct-horse-9';
const COULD_NOT = "Couldn't draft that, please add it manually";

const uniqueName = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A new signed-in user with the given tags, on the task list. */
async function signedInWithTags(page: Page, tags: string[]) {
  const registered = await page.request.post('/api/auth/register', {
    data: { username: uniqueName('quickadd'), password: PASSWORD },
  });
  expect(registered.ok()).toBe(true);
  for (const name of tags) {
    const created = await page.request.post('/api/tags', { data: { name, colour: 'green' } });
    expect(created.ok()).toBe(true);
  }
  await page.goto('/');
}

const box = (page: Page) => page.getByLabel('Quick add with AI');
const card = (page: Page) => page.getByRole('region', { name: 'Draft task' });
const rows = (page: Page) => page.getByRole('list', { name: 'Your tasks' }).getByRole('listitem');

async function draftFrom(page: Page, sentence: string) {
  await box(page).fill(sentence);
  await box(page).press('Enter');
  await expect(card(page)).toBeVisible();
}

// Against the real API with the fake provider (DEC-350).
test('draft, confirm and see the task in the list after a reload', async ({ page }) => {
  await signedInWithTags(page, ['Home']);
  await draftFrom(page, 'pay rent friday, high priority, home');
  await expect(card(page).getByRole('heading', { name: 'Pay rent' })).toBeVisible();
  await expect(card(page).getByText('High priority')).toBeVisible();
  await expect(card(page).getByText('Home')).toBeVisible();
  await card(page).getByRole('button', { name: 'Confirm' }).click();
  await expect(rows(page).filter({ hasText: 'Pay rent' })).toHaveCount(1);
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  const row = rows(page).filter({ hasText: 'Pay rent' });
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Home')).toBeVisible();
});

test('edit the draft in the normal form, then confirm with the edits', async ({ page }) => {
  await signedInWithTags(page, []);
  await draftFrom(page, 'buy milk tomorrow');
  await expect(card(page).getByText(/^Due [A-Z][a-z]{2} \d{1,2}, \d{4}$/)).toBeVisible();
  await card(page).getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByRole('form', { name: 'Edit draft' });
  await expect(editor.getByLabel('Draft title')).toHaveValue('Buy milk');
  await editor.getByLabel('Draft title').fill('Buy oat milk');
  await editor.getByLabel('Draft priority').selectOption('low');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(rows(page).filter({ hasText: 'Buy oat milk' })).toHaveCount(1);
  await expect(rows(page).filter({ hasText: 'Buy milk' })).toHaveCount(0);
});

test('discard adds nothing, even after a reload', async ({ page }) => {
  await signedInWithTags(page, []);
  await draftFrom(page, 'water the plants');
  await card(page).getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('region', { name: 'How was the draft?' })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await page.reload();
  await expect(rows(page)).toHaveCount(0);
});

test('a draft that cannot be made shows the fallback and opens the normal form', async ({
  page,
}) => {
  await signedInWithTags(page, []);
  await box(page).fill('gibberish');
  await box(page).press('Enter');
  await expect(page.getByText(COULD_NOT)).toBeVisible();
  await expect(box(page)).toHaveValue('gibberish');
  await expect(page.getByLabel('New task')).toBeFocused();
  await page.getByLabel('New task').fill('Water the plants');
  await page.getByLabel('New task').press('Enter');
  await expect(rows(page).filter({ hasText: 'Water the plants' })).toHaveCount(1);
});

test('keyboard only: from the box to Confirm and the new task, with a visible focus ring, then thumbs up stored', async ({
  page,
}) => {
  await signedInWithTags(page, []);
  await box(page).focus();
  await page.keyboard.type('call the bank');
  await page.keyboard.press('Enter');
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toBeFocused();
  await page.keyboard.press('Tab');
  const confirm = card(page).getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(rows(page).filter({ hasText: 'Call the bank' })).toHaveCount(1);
  // The prompt after a confirm: a thumbs up is stored by the real API (the register limit is 5 per
  // hour per address, so this rides on a journey that already signed up rather than adding a user).
  const sent = page.waitForResponse(
    (response) => response.url().includes('/feedback') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Good draft' }).click();
  expect((await sent).status()).toBe(201);
  await expect(page.getByText('Thanks for the feedback.')).toBeVisible();
});

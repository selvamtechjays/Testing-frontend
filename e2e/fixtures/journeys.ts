import {
  expect,
  request as apiRequest,
  type APIRequestContext,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import { randomBytes } from 'node:crypto';

/** A username the backend accepts (3 to 30 letters, numbers, underscores), unique per call. */
export const uniqueUsername = (prefix = 'e2e') =>
  `${prefix}_${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

/** A generated password for a user created by the test; never written in a test. */
export const generatedPassword = () => randomBytes(9).toString('base64url');

/** Adds a task through the New task field on / and waits until its row is listed. */
export async function addTaskThroughForm(page: Page, title: string): Promise<void> {
  await page.getByRole('textbox', { name: 'New task' }).fill(title);
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(
    page.getByRole('list', { name: 'Your tasks' }).getByText(title, { exact: true }),
  ).toBeVisible();
}

/** Collects every DELETE /api/tasks/<id> the page sends, to assert that none (or one) went out. */
export function watchTaskDeletes(page: Page): Request[] {
  const seen: Request[] = [];
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && /\/api\/tasks\/[^/?]+/.test(r.url())) seen.push(r);
  });
  return seen;
}

/** Clicks and waits until the PATCH /api/tasks/<id> it sends is answered with 2xx (the UI updates before the save). */
export async function clickAndWaitForSave(page: Page, target: Locator): Promise<void> {
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && /\/api\/tasks\/[^/?]+/.test(r.url()),
  );
  await target.click();
  expect((await saved).ok(), 'the task update was saved').toBe(true);
}

/** Tracks PATCH /api/tasks/<id> requests: how many were sent and how many are still unanswered. */
export function watchTaskSaves(page: Page): { sent: () => number; pending: () => number } {
  let sent = 0;
  let done = 0;
  const isSave = (r: Request) => r.method() === 'PATCH' && /\/api\/tasks\/[^/?]+/.test(r.url());
  page.on('request', (r) => {
    if (isSave(r)) sent++;
  });
  page.on('requestfinished', (r) => {
    if (isSave(r)) done++;
  });
  page.on('requestfailed', (r) => {
    if (isSave(r)) done++;
  });
  return { sent: () => sent, pending: () => sent - done };
}

/** The server's status for the task with this title, as the screen words it: "Pending" or "Completed". */
export async function serverStatusOf(api: APIRequestContext, title: string): Promise<string> {
  const res = await api.get('/api/tasks');
  expect(res.status()).toBe(200);
  const tasks = ((await res.json()) as { tasks: { title: string; status: string }[] }).tasks;
  const task = tasks.find((t) => t.title === title);
  expect(task, `the server lists "${title}"`).toBeDefined();
  return task!.status === 'completed' ? 'Completed' : 'Pending';
}

/**
 * Signs the user in once with the right password from a separate client, which clears the
 * server's failed sign-in count for that username (DEC-303: 5 failures per 15 minutes).
 * Wrong-password tests call it after their checks, so repeated runs never lock the shared user out.
 */
export async function clearFailedSignIns(
  baseURL: string,
  user: { username: string; password: string },
): Promise<void> {
  const api = await apiRequest.newContext({ baseURL });
  try {
    const res = await api.post('/api/auth/login', {
      data: { username: user.username, password: user.password },
    });
    expect(res.ok(), `the clearing sign-in for ${user.username} returned ${res.status()}`).toBe(
      true,
    );
  } finally {
    await api.dispose();
  }
}

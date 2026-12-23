import {
  expect,
  request as apiRequest,
  type APIRequestContext,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A username the backend accepts (3 to 30 letters, numbers, underscores), unique per call. */
export const uniqueUsername = (prefix = 'e2e') =>
  `${prefix}_${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

/** A generated password for a user created by the test; never written in a test. */
export const generatedPassword = () => randomBytes(9).toString('base64url');

/** Adds a task through the New task field on / and waits until the server has saved it and its row is listed. */
export async function addTaskThroughForm(page: Page, title: string): Promise<void> {
  await page.getByRole('textbox', { name: 'New task' }).fill(title);
  // The row shows before the save is answered; a test that moves the clock or reloads must not race it.
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/tasks',
  );
  await page.getByRole('button', { name: 'Add' }).click();
  expect((await saved).ok(), 'the new task was not saved').toBe(true);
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

/*
 * DEC-303 counts failed sign-ins per username (5 per 15 minutes) and all sign-ins per address
 * (10 per 15 minutes). Wrong-password tests share a user, so this machine keeps its own log of the
 * failures it caused and clears the count with one right-password sign-in only when the next
 * failure would reach the per-username limit: about once every 4 runs, not after every run.
 */
const FAILED_SIGN_IN_LIMIT = 5;
const FAILED_SIGN_IN_WINDOW_MS = 15 * 60_000;
const failureLogFor = (baseURL: string, username: string) =>
  path.join(
    os.tmpdir(),
    'tasknest-e2e-users',
    `failed-${createHash('sha256').update(`${baseURL} ${username}`).digest('hex').slice(0, 12)}.json`,
  );

/**
 * Call before the test's wrong-password attempt; records it and keeps the user under the limit.
 * clearAt: how many logged failures trigger the clearing sign-in (at most 4). Give each shared user
 * a different value so two users' clearing sign-ins rarely land in the same run.
 */
export async function makeRoomForFailedSignIn(
  baseURL: string,
  user: { username: string; password: string },
  clearAt = FAILED_SIGN_IN_LIMIT - 1,
): Promise<void> {
  const file = failureLogFor(baseURL, user.username);
  let times: number[] = [];
  try {
    times = (JSON.parse(fs.readFileSync(file, 'utf8')) as number[]).filter(
      (t) => Date.now() - t < FAILED_SIGN_IN_WINDOW_MS,
    );
  } catch {
    // No readable log: the server may hold failures this machine has not seen, so clear first.
    times = Array.from({ length: FAILED_SIGN_IN_LIMIT - 1 }, () => Date.now());
  }
  if (times.length >= Math.min(clearAt, FAILED_SIGN_IN_LIMIT - 1)) {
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
    times = [];
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify([...times, Date.now()]), { mode: 0o600 });
}

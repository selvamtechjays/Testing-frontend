import { expect, request as apiRequest, test, type BrowserContext } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/*
 * Real-backend specs share three users (A, B, C) instead of signing up a new user per test.
 * The backend allows 5 sign-ups per client address per hour and 10 sign-ins per 15 minutes,
 * fixed by decision (DEC-303), so a suite that signs up per test cannot pass in one run.
 *
 * Each user's session is saved outside the repo and reused across runs. A test that takes a
 * user first deletes that user's tasks and tags, so the user owns exactly what the test then
 * creates. The real-backend project runs on one worker, so no two tests hold a user at once.
 */

export type Slot = 'A' | 'B' | 'C';
const SLOTS: Slot[] = ['A', 'B', 'C'];

type Cookies = Awaited<ReturnType<BrowserContext['storageState']>>['cookies'];
export interface SharedUser {
  username: string;
  password: string;
  cookies: Cookies;
}

const folderFor = (baseURL: string) =>
  path.join(
    os.tmpdir(),
    'tasknest-e2e-users',
    createHash('sha256').update(baseURL).digest('hex').slice(0, 12),
  );
const fileFor = (baseURL: string, slot: Slot) => path.join(folderFor(baseURL), `${slot}.json`);

function readSaved(baseURL: string, slot: Slot): SharedUser | undefined {
  try {
    return JSON.parse(fs.readFileSync(fileFor(baseURL, slot), 'utf8')) as SharedUser;
  } catch {
    return undefined;
  }
}

function save(baseURL: string, slot: Slot, user: SharedUser): SharedUser {
  // Owner-only: the file holds a test user's session and generated password.
  fs.mkdirSync(folderFor(baseURL), { recursive: true, mode: 0o700 });
  fs.writeFileSync(fileFor(baseURL, slot), JSON.stringify(user), { mode: 0o600 });
  return user;
}

async function sessionIsLive(baseURL: string, cookies: Cookies): Promise<boolean> {
  const api = await apiRequest.newContext({ baseURL, storageState: { cookies, origins: [] } });
  try {
    return (await api.get('/api/auth/me')).ok();
  } finally {
    await api.dispose();
  }
}

/**
 * A live session for the slot: the saved one if the server still accepts it, else a sign-in with
 * the saved name (a test may have logged it out), else one new sign-up.
 */
export async function ensureSharedUser(baseURL: string, slot: Slot): Promise<SharedUser> {
  const saved = readSaved(baseURL, slot);
  if (saved && (await sessionIsLive(baseURL, saved.cookies))) return saved;
  const api = await apiRequest.newContext({ baseURL });
  try {
    if (saved) {
      const login = await api.post('/api/auth/login', {
        data: { username: saved.username, password: saved.password },
      });
      if (login.ok())
        return save(baseURL, slot, { ...saved, cookies: (await api.storageState()).cookies });
    }
    // 3 to 30 letters, numbers and underscores; the password is generated, never written in a test.
    const username = `e2e${slot.toLowerCase()}_${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
    const password = randomBytes(12).toString('base64url');
    const registered = await api.post('/api/auth/register', { data: { username, password } });
    expect(registered.ok(), `sign-up for shared user ${slot} returned ${registered.status()}`).toBe(
      true,
    );
    return save(baseURL, slot, { username, password, cookies: (await api.storageState()).cookies });
  } finally {
    await api.dispose();
  }
}

/** Deletes every task and tag the signed-in user owns, so the test starts from an empty account. */
async function emptyAccount(context: BrowserContext): Promise<void> {
  const api = context.request;
  const tasks = await api.get('/api/tasks');
  expect(tasks.ok()).toBe(true);
  for (const { id } of ((await tasks.json()) as { tasks: { id: string }[] }).tasks) {
    expect((await api.delete(`/api/tasks/${id}`)).ok()).toBe(true);
  }
  const tags = await api.get('/api/tags');
  expect(tags.ok()).toBe(true);
  for (const { id } of ((await tags.json()) as { tags: { id: string }[] }).tags) {
    expect((await api.delete(`/api/tags/${id}`)).ok()).toBe(true);
  }
}

const usedByTest = new Map<string, number>();

/**
 * Signs the context in as the next shared user for the running test (A, then B, then C) and
 * empties that user's account. Replaces signing up a new user, which the backend rate-limits.
 * Returns the user, for tests that sign in through the form with its name and password.
 */
export async function signInAsEmptyUser(context: BrowserContext): Promise<SharedUser> {
  const info = test.info();
  const key = `${info.testId}:${info.repeatEachIndex}:${info.retry}`;
  const index = usedByTest.get(key) ?? 0;
  usedByTest.set(key, index + 1);
  const slot = SLOTS[index];
  if (!slot) throw new Error('A test can use at most three shared users (A, B, C).');
  const user = await ensureSharedUser(info.project.use.baseURL as string, slot);
  await context.clearCookies();
  await context.addCookies(user.cookies);
  await emptyAccount(context);
  return user;
}

export const SHARED_SLOTS = SLOTS;

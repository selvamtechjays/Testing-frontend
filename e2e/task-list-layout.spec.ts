// tier: e2e
// requires: frontend-running (Playwright webServer builds and previews the app); backend stubbed with page.route
import type { Browser, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

// Task-45 (DEC-380): the Task List fills the window; Sign in / Create account keep their card.
const USER = { id: '665f1c0e9b1d8a3f4c2e7a10', username: 'selvam' };
const json = (status: number, body?: unknown) => ({
  status,
  contentType: 'application/json',
  body: body === undefined ? '' : JSON.stringify(body),
});
const REM = 16;
// The Undo message's bottom offset from 48rem up (--space-5, UndoMessage.css).
const UNDO_BOTTOM = 2 * REM;
// The resolved page background per colour scheme (index.css --color-bg, as theme.spec asserts).
const PAGE_BG = { light: '#ffffff', dark: '#0f0f17' } as const;
const SIGNED_OUT = json(401, { error: { code: 'UNAUTHENTICATED', message: 'Not signed in.' } });

const seed = () =>
  [
    ['n', 'Plan launch', 'pending'],
    ['m', 'Old idea', 'pending'],
    ['o', 'Send logo', 'completed'],
  ].map(([id, title, status]) => ({
    id,
    title,
    status,
    createdAt: '2026-11-07T12:00:00.000Z',
    dueDate: null,
    priority: 'medium',
  }));

/** Signed in, with the given tasks. A search with text matches nothing; DELETE removes the task. */
async function stubSignedIn(page: Page, withTasks = true) {
  const tasks = withTasks ? seed() : [];
  await page.route('**/api/auth/me', (route) => route.fulfill(json(200, { user: USER })));
  await page.route(/\/api\/tags(\?.*)?$/, (route) => route.fulfill(json(200, { tags: [] })));
  await page.route(/\/api\/tasks(\?.*)?$/, (route) => {
    const searching = new URL(route.request().url()).searchParams.has('search');
    return route.fulfill(json(200, { tasks: searching ? [] : tasks }));
  });
  await page.route('**/api/tasks/*', (route) => {
    const id = route.request().url().split('/').pop() as string;
    const index = tasks.findIndex((task) => task.id === id);
    if (index >= 0) tasks.splice(index, 1);
    return route.fulfill({ status: 204 });
  });
}

/** Horizontal geometry of the frame, read in the browser (the e2e project has no DOM types). */
async function frame(page: Page) {
  return page.evaluate(`(() => {
    const box = (selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    };
    const style = getComputedStyle(document.querySelector('main'));
    return {
      main: box('main'),
      brand: box('.shell-brand'),
      actions: box('.shell-actions'),
      padLeft: parseFloat(style.paddingLeft),
      padRight: parseFloat(style.paddingRight),
      viewport: document.documentElement.clientWidth,
    };
  })()`) as Promise<{
    main: { left: number; right: number; width: number };
    brand: { left: number };
    actions: { right: number };
    padLeft: number;
    padRight: number;
    viewport: number;
  }>;
}

/** The Task List's blocks, top to bottom (BR-2): heading, add form, filter bar, task list. */
const listBlocks = (page: Page): [string, Locator][] => [
  ['heading', page.getByRole('heading', { level: 1 })],
  ['add form', page.locator('form.add-task-form')],
  ['filter bar', page.getByRole('group', { name: 'Filter and sort tasks' })],
  ['task list', page.getByRole('list', { name: 'Your tasks' })],
];

/** A block's horizontal edges in the window. */
const edges = async (block: Locator) => {
  const box = await block.boundingBox();
  if (!box) throw new Error('block is not laid out');
  return { left: box.x, right: box.x + box.width };
};

/** The blocks' names, ordered by where each starts down the page. */
async function blockSequence(page: Page) {
  const placed = await Promise.all(
    listBlocks(page).map(async ([name, block]) => ({ name, top: (await block.boundingBox())?.y })),
  );
  return placed.sort((a, b) => (a.top ?? 0) - (b.top ?? 0)).map(({ name }) => name);
}

/** Where the blocks break one column in order: each must start below the last and at the brand's left. */
async function columnFaults(page: Page) {
  const brand = await edges(page.locator('.shell-brand'));
  const faults: string[] = [];
  let previousBottom = -Infinity;
  for (const [name, block] of listBlocks(page)) {
    const box = await block.boundingBox();
    if (!box) throw new Error(`${name} is not laid out`);
    if (box.y < previousBottom) faults.push(`${name} starts above the block before it ends`);
    if (Math.abs(box.x - brand.left) > 1)
      faults.push(`${name} left ${box.x} is off the brand's ${brand.left}`);
    previousBottom = box.y + box.height;
  }
  return faults;
}

const noSideways = async (page: Page) => {
  const { scrollWidth, clientWidth } = (await page.evaluate(
    '({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })',
  )) as { scrollWidth: number; clientWidth: number };
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

/** Asserts the content spans the window and lines up with the header at one width. */
async function expectFillsWindow(page: Page, width: number) {
  await stubSignedIn(page);
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('listitem').first()).toBeVisible();
  const f = await frame(page);
  // The main box spans the whole window; its content box is the window minus the side padding.
  expect(f.main.width).toBeCloseTo(f.viewport, 0);
  expect(f.main.left + f.padLeft).toBeCloseTo(f.brand.left, 0);
  expect(f.main.right - f.padRight).toBeCloseTo(f.actions.right, 0);
  // The add form, filter bar and task list each run from the brand's left to the actions' right.
  for (const [name, block] of listBlocks(page).slice(1)) {
    const row = await edges(block);
    expect(row.left, `${name} left`).toBeCloseTo(f.brand.left, 0);
    expect(row.right, `${name} right`).toBeCloseTo(f.actions.right, 0);
  }
}

test.describe('Task List fills the window (Task-45)', () => {
  test('at 1440px the content spans the window and lines up with the header (AC-1 AC-2 TS-1)', async ({
    page,
  }) => {
    await expectFillsWindow(page, 1440);
  });

  test('at 1920px the content still fills the window with no cap (AC-3 TS-2)', async ({ page }) => {
    await expectFillsWindow(page, 1920);
  });

  test('stays one column in the same order at 768px and 1440px (AC-4 TS-3)', async ({ page }) => {
    await stubSignedIn(page);
    const sequences: string[][] = [];
    for (const width of [768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.getByRole('listitem').first()).toBeVisible();
      // Poll until the page-enter rise settles, then every block is stacked and left-aligned.
      await expect.poll(() => columnFaults(page), `one column at ${width}px`).toEqual([]);
      sequences.push(await blockSequence(page));
    }
    // The same blocks in the same order at both widths.
    expect(sequences[0]).toEqual(listBlocks(page).map(([name]) => name));
    expect(sequences[1]).toEqual(sequences[0]);
  });
});

/** Asserts a signed-out screen keeps its narrow, centred card at 1440px. */
async function expectNarrowCard(page: Page, path: string) {
  await page.route('**/api/auth/me', (route) => route.fulfill(SIGNED_OUT));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path);
  const auth = page.locator('.auth');
  await expect(auth).toBeVisible();
  const card = await edges(auth);
  expect(card.right - card.left).toBeLessThanOrEqual(26 * REM);
  // Centred: equal gaps either side of the card, measured against the window without its scrollbar.
  const windowWidth = (await page.evaluate('document.documentElement.clientWidth')) as number;
  expect(card.left + card.right).toBeCloseTo(windowWidth, 0);
}

test.describe('Task List fills the window: narrow and auth screens (Task-45)', () => {
  test('at 360px nothing scrolls sideways (AC-6 TS-5)', async ({ page }) => {
    await stubSignedIn(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await noSideways(page);
  });

  test('/signin keeps a narrow centred card at 1440px (AC-5 TS-4)', async ({ page }) => {
    await expectNarrowCard(page, '/signin');
  });

  test('/register keeps a narrow centred card at 1440px (AC-5 TS-4)', async ({ page }) => {
    await expectNarrowCard(page, '/register');
  });
});

test.describe('Task List fills the window: edge states (Task-45)', () => {
  test('the empty and no-match messages keep a short line (AC-7 TS-6)', async ({ page }) => {
    await stubSignedIn(page, false);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const text = page.getByText('No tasks yet. Add your first task above.', { exact: true });
    await expect(text).toBeVisible();
    expect((await text.boundingBox())?.width).toBeLessThanOrEqual(20 * REM);

    await page.getByRole('searchbox', { name: 'Search tasks' }).fill('zzz');
    const noMatch = page.locator('.task-list-no-match .task-list-empty-text');
    await expect(noMatch).toBeVisible();
    expect((await noMatch.boundingBox())?.width).toBeLessThanOrEqual(20 * REM);
  });

  test('the Undo message stays at the bottom centre (AC-8 TS-7)', async ({ page }) => {
    await stubSignedIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Delete Old idea' }).click();
    const toast = page.getByRole('status').filter({ hasText: /Task deleted/ });
    await expect(toast).toBeVisible();
    // Poll until the slide-in settles: the toast's centre is half the window.
    await expect
      .poll(async () => {
        const box = await toast.boundingBox();
        return box ? Math.round(box.x + box.width / 2) : -1;
      })
      .toBe(720);
    // ...and its bottom edge sits the --space-5 offset above the window's bottom.
    const windowHeight = page.viewportSize()?.height ?? 0;
    await expect
      .poll(async () => {
        const box = await toast.boundingBox();
        return box ? Math.round(windowHeight - (box.y + box.height)) : -1;
      })
      .toBe(UNDO_BOTTOM);
  });
});

/** Opens notes, tags and Manage tags at 1440px under one colour scheme; none may scroll sideways. */
async function expectPanelsClean(browser: Browser, scheme: 'light' | 'dark') {
  const context = await browser.newContext({
    colorScheme: scheme,
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    await stubSignedIn(page);
    await page.goto('/');
    await expect(page.getByRole('listitem').first()).toBeVisible();
    // The scheme really applied: the page background resolves to that scheme's token.
    expect(
      await page.evaluate(
        "getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim()",
      ),
    ).toBe(PAGE_BG[scheme]);

    await page.getByRole('button', { name: 'Notes for Plan launch' }).click();
    await expect(page.getByRole('textbox', { name: /notes/i }).first()).toBeVisible();
    await noSideways(page);

    await page.getByRole('button', { name: 'Tags for Plan launch' }).click();
    await expect(page.getByRole('group', { name: 'Tags panel for Plan launch' })).toBeVisible();
    await noSideways(page);

    await page.getByRole('button', { name: 'Manage tags' }).click();
    await expect(page.getByRole('heading', { name: 'Manage tags' })).toBeVisible();
    await noSideways(page);
  } finally {
    await context.close();
  }
}

test.describe('Task List fills the window: panels (Task-45)', () => {
  test('notes, tags and Manage tags open cleanly at 1440px in light (AC-9 AC-10 TS-8)', async ({
    browser,
  }) => {
    await expectPanelsClean(browser, 'light');
  });

  test('notes, tags and Manage tags open cleanly at 1440px in dark (AC-9 AC-10 TS-8)', async ({
    browser,
  }) => {
    await expectPanelsClean(browser, 'dark');
  });
});

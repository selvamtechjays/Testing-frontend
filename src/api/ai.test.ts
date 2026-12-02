// tier: integration
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDraft } from '../test/builders/draft';
import { buildTask } from '../test/builders/task';
import {
  AI_MESSAGES,
  confirmDraftRefused,
  confirmDraftReturning,
  discardDraftRefused,
  discardDraftReturning,
  feedbackFails,
  feedbackStored,
  getDraftReturning,
  quickAddFails,
  quickAddInvalid,
  quickAddRateLimited,
  quickAddReturning,
  recordAiRequests,
} from '../test/mocks/ai';
import { server } from '../test/mocks/server';
import { ApiError, setUnauthorizedHandler } from './client';
import { confirmDraft, discardDraft, getDraft, quickAdd, sendFeedback } from './ai';
import { ERROR_CODES } from './types';

const TODAY = '2026-12-02';

async function refusalOf(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.restoreAllMocks();
});

describe('quick-add call (EP-AI-01, AC-1)', () => {
  it('sends the sentence with the local date and returns the draft (AC-1)', async () => {
    const draft = buildDraft({ title: 'Pay rent', dueDate: '2026-12-04', priority: 'high' });
    server.use(quickAddReturning(draft));
    const sent = recordAiRequests();
    await expect(quickAdd('pay rent friday', TODAY)).resolves.toEqual(draft);
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/ai/quick-add',
        body: { text: 'pay rent friday', today: TODAY },
      },
    ]);
  });

  it('returns a needs_human draft as a success, not an error (AC-1 AC-7)', async () => {
    const draft = buildDraft({ status: 'needs_human' });
    server.use(quickAddReturning(draft));
    await expect(quickAdd('???', TODAY)).resolves.toMatchObject({ status: 'needs_human' });
  });

  it('puts no deadline of its own on a slow draft (about 30 s)', async () => {
    server.use(quickAddReturning(buildDraft()));
    const spy = vi.spyOn(globalThis, 'fetch');
    await quickAdd('anything', TODAY);
    const init = spy.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeUndefined();
  });

  it('names the sentence field on a 400 (AC-1)', async () => {
    server.use(quickAddInvalid());
    const error = await refusalOf(quickAdd('x', TODAY));
    expect([error.status, error.code, error.fields.text]).toEqual([
      400,
      'VALIDATION',
      AI_MESSAGES.text,
    ]);
  });

  it('maps a 429 to the RATE_LIMITED code (DEC-321)', async () => {
    server.use(quickAddRateLimited);
    const error = await refusalOf(quickAdd('x', TODAY));
    expect([error.status, error.code]).toEqual([429, ERROR_CODES.rateLimited]);
  });

  it('maps a 500 to an ApiError the caller can tell from a draft', async () => {
    server.use(quickAddFails(500));
    expect((await refusalOf(quickAdd('x', TODAY))).status).toBe(500);
  });

  it('reports a network failure as status 0 NETWORK', async () => {
    server.use(http.post('/api/ai/quick-add', () => HttpResponse.error()));
    const error = await refusalOf(quickAdd('x', TODAY));
    expect([error.status, error.code]).toEqual([0, 'NETWORK']);
  });

  it('runs the one global handler on a 401 UNAUTHENTICATED (AC-14)', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    server.use(
      http.post('/api/ai/quick-add', () =>
        HttpResponse.json({ error: { code: 'UNAUTHENTICATED', message: 'No.' } }, { status: 401 }),
      ),
    );
    await refusalOf(quickAdd('x', TODAY));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('confirm call (EP-AI-02, AC-10)', () => {
  it('sends the edits when there are some and returns the task (AC-10)', async () => {
    const task = buildTask({ title: 'Pay the rent' });
    server.use(confirmDraftReturning(task));
    const sent = recordAiRequests();
    await expect(
      confirmDraft('d1', { title: 'Pay the rent', dueDate: null, priority: 'low' }),
    ).resolves.toEqual({ task });
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/ai/drafts/d1/confirm',
        body: { edits: { title: 'Pay the rent', dueDate: null, priority: 'low' } },
      },
    ]);
  });

  it('sends an empty body when nothing was edited (AC-10)', async () => {
    server.use(confirmDraftReturning(buildTask()));
    const sent = recordAiRequests();
    await confirmDraft('d1');
    expect(sent[0].body).toEqual({});
  });

  it('reads a task with missing fields the way the list does', async () => {
    const bare = { id: 't1', title: 'Old', status: 'pending', createdAt: '2026-11-07T12:00:00Z' };
    server.use(
      http.post('/api/ai/drafts/:id/confirm', () =>
        HttpResponse.json({ task: bare }, { status: 201 }),
      ),
    );
    const { task } = await confirmDraft('d1');
    expect(task).toMatchObject({ dueDate: null, priority: 'medium', notes: null, tags: [] });
  });

  it('encodes the draft id in the path', async () => {
    server.use(
      http.post('/api/ai/drafts/:id/confirm', () => HttpResponse.json({ task: buildTask() })),
    );
    const sent = recordAiRequests();
    await confirmDraft('a/b');
    expect(sent[0].path).toBe('/api/ai/drafts/a%2Fb/confirm');
  });

  it('maps a 409 to the CONFLICT code (AC-10)', async () => {
    server.use(confirmDraftRefused(409));
    const error = await refusalOf(confirmDraft('d1'));
    expect([error.status, error.code]).toEqual([409, ERROR_CODES.conflict]);
  });

  it('maps a 404 to NOT_FOUND (AC-14)', async () => {
    server.use(confirmDraftRefused(404));
    const error = await refusalOf(confirmDraft('d1'));
    expect([error.status, error.code]).toEqual([404, 'NOT_FOUND']);
  });
});

describe('discard, feedback and read calls (EP-AI-03..05)', () => {
  it('posts the discard with no body and returns the discarded draft (AC-11)', async () => {
    const draft = buildDraft();
    server.use(discardDraftReturning(draft));
    const sent = recordAiRequests();
    await expect(discardDraft(draft.id)).resolves.toMatchObject({ status: 'discarded' });
    expect(sent).toEqual([
      { method: 'POST', path: `/api/ai/drafts/${draft.id}/discard`, body: undefined },
    ]);
  });

  it('maps a refused discard to its status and code (AC-11)', async () => {
    server.use(discardDraftRefused(409));
    const error = await refusalOf(discardDraft('d1'));
    expect([error.status, error.code]).toEqual([409, ERROR_CODES.conflict]);
  });

  it('sends a good verdict alone (AC-12)', async () => {
    server.use(feedbackStored);
    const sent = recordAiRequests();
    await expect(sendFeedback('d1', { verdict: 'good' })).resolves.toMatchObject({
      verdict: 'good',
      correct: null,
    });
    expect(sent[0].body).toEqual({ verdict: 'good' });
  });

  it('sends a bad verdict with the correction (AC-12)', async () => {
    server.use(feedbackStored);
    const sent = recordAiRequests();
    const correct = { title: 'Pay rent', dueDate: '2026-12-04', priority: 'high' as const };
    await sendFeedback('d1', { verdict: 'bad', correct });
    expect(sent[0].body).toEqual({ verdict: 'bad', correct });
  });

  it('maps a refused feedback to its status and code (AC-12)', async () => {
    server.use(feedbackFails(409));
    const error = await refusalOf(sendFeedback('d1', { verdict: 'good' }));
    expect([error.status, error.code]).toEqual([409, ERROR_CODES.conflict]);
  });

  it('reads a draft back with its created task id and feedback (AC-13)', async () => {
    const read = {
      ...buildDraft({ status: 'confirmed' }),
      createdTaskId: 't9',
      feedback: { verdict: 'good', correct: null, createdAt: '2026-12-02T10:00:00.000Z' },
    };
    server.use(getDraftReturning(read));
    await expect(getDraft(read.id)).resolves.toEqual(read);
  });
});

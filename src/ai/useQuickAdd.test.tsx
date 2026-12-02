// tier: integration
import { act, renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setUnauthorizedHandler } from '../api/client';
import type { Draft } from '../api/types';
import { localToday } from '../lib/localDate';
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
  quickAddFails,
  quickAddInvalid,
  quickAddRateLimited,
  quickAddReturning,
  quickAddSlow,
  recordAiRequests,
} from '../test/mocks/ai';
import { server } from '../test/mocks/server';
import { isQuickAddBusy, quickAddMessage, useQuickAdd } from './useQuickAdd';

function setup() {
  const adopt = vi.fn();
  const hook = renderHook(() => useQuickAdd({ adopt }));
  return { ...hook, adopt };
}
type Setup = ReturnType<typeof setup>;

async function typeSentence(view: Setup, text: string) {
  await act(async () => view.result.current.setText(text));
}

async function draftWith(view: Setup, draft: Draft, text = 'pay rent friday') {
  server.use(quickAddReturning(draft));
  await typeSentence(view, text);
  await act(async () => {
    await view.result.current.submit();
  });
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.restoreAllMocks();
});

describe('quick-add hook: drafting (AC-1 AC-7 AC-17)', () => {
  it('starts idle with an empty box and nothing to say', () => {
    const { result } = setup();
    expect(result.current.state).toMatchObject({ phase: 'idle', text: '', draft: null });
    expect(quickAddMessage(result.current.state)).toEqual({ text: '', isError: false });
  });

  it('sends the trimmed sentence with the local date and holds the ready draft (AC-1 AC-17)', async () => {
    const view = setup();
    const draft = buildDraft({ title: 'Pay rent', priority: 'high' });
    const sent = recordAiRequests();
    await draftWith(view, draft, '  pay rent friday  ');
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/ai/quick-add',
        body: { text: 'pay rent friday', today: localToday() },
      },
    ]);
    expect(view.result.current.state).toMatchObject({ phase: 'ready', draft });
    expect(quickAddMessage(view.result.current.state).text).toBe('Draft ready');
  });

  it('sends nothing for an empty or whitespace-only sentence (DEC-344)', async () => {
    const view = setup();
    const sent = recordAiRequests();
    await typeSentence(view, '    ');
    await act(async () => {
      await view.result.current.submit();
    });
    expect(sent).toEqual([]);
    expect(view.result.current.state.phase).toBe('idle');
  });

  it('is busy while the draft is out and ignores a second submit (DEC-342)', async () => {
    const view = setup();
    const slow = quickAddSlow(buildDraft());
    server.use(slow.handler);
    const sent = recordAiRequests();
    await typeSentence(view, 'buy milk');
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = view.result.current.submit();
    });
    expect(view.result.current.state.phase).toBe('drafting');
    expect(isQuickAddBusy(view.result.current.state.phase)).toBe(true);
    expect(quickAddMessage(view.result.current.state).text).toBe('Drafting...');
    await act(async () => {
      await view.result.current.submit();
    });
    slow.release();
    await act(async () => first);
    expect(sent.filter((request) => request.path === '/api/ai/quick-add')).toHaveLength(1);
    expect(view.result.current.state.phase).toBe('ready');
  });

  it('turns a needs_human draft into the fallback and keeps the sentence (AC-21 DEC-345)', async () => {
    const view = setup();
    await draftWith(view, buildDraft({ status: 'needs_human' }), 'gibberish');
    expect(view.result.current.state).toMatchObject({
      phase: 'needs_human',
      text: 'gibberish',
      draft: null,
    });
    expect(quickAddMessage(view.result.current.state)).toEqual({
      text: "Couldn't draft that, please add it manually",
      isError: true,
    });
  });

  it('shows the slow-down message on a 429 and keeps the sentence (DEC-321)', async () => {
    const view = setup();
    server.use(quickAddRateLimited);
    await typeSentence(view, 'again');
    await act(async () => {
      await view.result.current.submit();
    });
    expect(view.result.current.state).toMatchObject({
      phase: 'idle',
      notice: 'rateLimited',
      text: 'again',
    });
    expect(quickAddMessage(view.result.current.state)).toEqual({
      text: AI_MESSAGES.rateLimited,
      isError: true,
    });
  });

  it("shows the server's words for a refused sentence and keeps it (AC-1)", async () => {
    const view = setup();
    server.use(quickAddInvalid('Type a sentence of 1 to 500 characters.'));
    await typeSentence(view, 'x');
    await act(async () => {
      await view.result.current.submit();
    });
    expect(view.result.current.state).toMatchObject({ phase: 'idle', text: 'x' });
    expect(quickAddMessage(view.result.current.state).text).toBe(
      'Type a sentence of 1 to 500 characters.',
    );
  });

  it.each([
    ['a 500', quickAddFails(500)],
    ['a 404', quickAddFails(404)],
    ['a network failure', http.post('/api/ai/quick-add', () => HttpResponse.error())],
  ])('falls back to add-it-manually on %s (DEC-345 AC-33)', async (_name, handler) => {
    const view = setup();
    server.use(handler);
    await typeSentence(view, 'pay rent');
    await act(async () => {
      await view.result.current.submit();
    });
    expect(view.result.current.state).toMatchObject({ phase: 'needs_human', text: 'pay rent' });
  });

  it('leaves a 401 to the one global handler and shows nothing of its own (AC-14)', async () => {
    const view = setup();
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    server.use(
      http.post('/api/ai/quick-add', () =>
        HttpResponse.json({ error: { code: 'UNAUTHENTICATED', message: 'No.' } }, { status: 401 }),
      ),
    );
    await typeSentence(view, 'pay rent');
    await act(async () => {
      await view.result.current.submit();
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(view.result.current.state).toMatchObject({ phase: 'idle', notice: 'none' });
    expect(quickAddMessage(view.result.current.state).text).toBe('');
  });
});

describe('quick-add hook: confirm and discard (AC-10 AC-11)', () => {
  it('confirms with no edits, adopts the task and clears the box (AC-10 DEC-346)', async () => {
    const view = setup();
    const draft = buildDraft();
    const task = buildTask({ title: 'Pay rent' });
    await draftWith(view, draft);
    server.use(confirmDraftReturning(task));
    const sent = recordAiRequests();
    await act(async () => {
      await view.result.current.confirm();
    });
    expect(view.adopt).toHaveBeenCalledWith(task);
    expect(sent).toEqual([
      { method: 'POST', path: `/api/ai/drafts/${draft.id}/confirm`, body: {} },
    ]);
    expect(view.result.current.state).toMatchObject({
      phase: 'feedback',
      outcome: 'confirmed',
      text: '',
    });
    expect(quickAddMessage(view.result.current.state).text).toBe('Task added.');
  });

  it('sends the edits it is given on confirm (AC-10 DEC-323)', async () => {
    const view = setup();
    const draft = buildDraft();
    await draftWith(view, draft);
    server.use(confirmDraftReturning(buildTask()));
    const sent = recordAiRequests();
    await act(async () => {
      await view.result.current.confirm({ title: 'Pay the rent', dueDate: null, priority: 'low' });
    });
    expect(sent[0].body).toEqual({
      edits: { title: 'Pay the rent', dueDate: null, priority: 'low' },
    });
  });

  it('closes the card on a 409 and adopts nothing (AC-10)', async () => {
    const view = setup();
    await draftWith(view, buildDraft());
    server.use(confirmDraftRefused(409));
    await act(async () => {
      await view.result.current.confirm();
    });
    expect(view.adopt).not.toHaveBeenCalled();
    expect(view.result.current.state).toMatchObject({
      phase: 'idle',
      draft: null,
      notice: 'alreadyAdded',
    });
    expect(quickAddMessage(view.result.current.state).text).toBe('That draft was already added.');
  });

  it('falls back to add-it-manually when the draft is gone, a 404 (AC-14 DEC-345)', async () => {
    const view = setup();
    await draftWith(view, buildDraft());
    server.use(confirmDraftRefused(404));
    await act(async () => {
      await view.result.current.confirm();
    });
    expect(view.adopt).not.toHaveBeenCalled();
    expect(view.result.current.state.phase).toBe('needs_human');
  });

  it('does nothing when there is no ready draft to confirm', async () => {
    const view = setup();
    const sent = recordAiRequests();
    await act(async () => {
      await view.result.current.confirm();
      await view.result.current.discard();
    });
    expect(sent).toEqual([]);
  });

  it('discards without adopting anything and opens the feedback step (AC-11)', async () => {
    const view = setup();
    const draft = buildDraft();
    await draftWith(view, draft);
    server.use(discardDraftReturning(draft));
    await act(async () => {
      await view.result.current.discard();
    });
    expect(view.adopt).not.toHaveBeenCalled();
    expect(view.result.current.state).toMatchObject({ phase: 'feedback', outcome: 'discarded' });
    expect(quickAddMessage(view.result.current.state).text).toBe('Draft discarded.');
  });

  it('closes the card on a refused discard, a 409 (AC-11)', async () => {
    const view = setup();
    await draftWith(view, buildDraft());
    server.use(discardDraftRefused(409));
    await act(async () => {
      await view.result.current.discard();
    });
    expect(view.result.current.state).toMatchObject({ phase: 'idle', notice: 'alreadyAdded' });
  });

  it('opens and closes the draft editor without a request (AC-19)', async () => {
    const view = setup();
    await draftWith(view, buildDraft());
    const sent = recordAiRequests();
    act(() => view.result.current.startEdit());
    expect(view.result.current.state.editing).toBe(true);
    act(() => view.result.current.cancelEdit());
    expect(view.result.current.state).toMatchObject({ editing: false, phase: 'ready' });
    expect(sent).toEqual([]);
  });

  it('allows a new sentence over a ready draft and drops the old card (DEC-342)', async () => {
    const view = setup();
    await draftWith(view, buildDraft({ title: 'First' }), 'first');
    await draftWith(view, buildDraft({ title: 'Second' }), 'second');
    expect(view.result.current.state.draft?.title).toBe('Second');
  });
});

describe('quick-add hook: feedback (AC-20)', () => {
  async function confirmed(view: Setup) {
    const draft = buildDraft();
    await draftWith(view, draft);
    server.use(confirmDraftReturning(buildTask()));
    await act(async () => {
      await view.result.current.confirm();
    });
    return draft;
  }

  it('sends a good verdict against the draft and says thanks (AC-20 DEC-348)', async () => {
    const view = setup();
    const draft = await confirmed(view);
    server.use(feedbackStored);
    const sent = recordAiRequests();
    await act(async () => {
      await view.result.current.sendFeedback({ verdict: 'good' });
    });
    expect(sent).toEqual([
      { method: 'POST', path: `/api/ai/drafts/${draft.id}/feedback`, body: { verdict: 'good' } },
    ]);
    expect(view.result.current.state).toMatchObject({ phase: 'done', notice: 'thanks' });
    expect(quickAddMessage(view.result.current.state).text).toBe('Thanks for the feedback.');
  });

  it('keeps the prompt open and the task added when a send fails (AC-20)', async () => {
    const view = setup();
    await confirmed(view);
    server.use(feedbackFails(500));
    await act(async () => {
      await view.result.current.sendFeedback({ verdict: 'good' });
    });
    expect(view.result.current.state).toMatchObject({ phase: 'feedback', feedback: 'failed' });
    expect(view.adopt).toHaveBeenCalledTimes(1);
  });

  it('closes quietly when the draft already has feedback, a 409 (AC-12)', async () => {
    const view = setup();
    await confirmed(view);
    server.use(feedbackFails(409));
    await act(async () => {
      await view.result.current.sendFeedback({ verdict: 'good' });
    });
    expect(view.result.current.state).toMatchObject({ phase: 'done', notice: 'none' });
  });

  it('dismisses the prompt without sending anything (AC-20)', async () => {
    const view = setup();
    await confirmed(view);
    const sent = recordAiRequests();
    act(() => view.result.current.dismissFeedback());
    expect(view.result.current.state).toMatchObject({ phase: 'done', draft: null });
    expect(sent).toEqual([]);
  });
});

describe('quick-add hook: cancelling (DEC-343)', () => {
  it('aborts the request in flight when it unmounts', async () => {
    const slow = quickAddSlow(buildDraft());
    server.use(slow.handler);
    const spy = vi.spyOn(globalThis, 'fetch');
    const view = setup();
    await typeSentence(view, 'buy milk');
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = view.result.current.submit();
    });
    const signal = (spy.mock.calls[0][1] as RequestInit).signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    view.unmount();
    expect(signal.aborted).toBe(true);
    slow.release();
    await pending;
  });

  it('ignores a late answer after it unmounts', async () => {
    const view = setup();
    const slow = quickAddSlow(buildDraft({ title: 'Old' }));
    server.use(slow.handler);
    await typeSentence(view, 'old');
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = view.result.current.submit();
    });
    view.unmount();
    slow.release();
    await pending;
    expect(view.result.current.state.draft).toBeNull();
  });
});

// tier: integration
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import App from '../App';
import type { Draft, Task } from '../api/types';
import { buildDraft } from '../test/builders/draft';
import { buildTask } from '../test/builders/task';
import {
  AI_MESSAGES,
  confirmDraftRefused,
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
import { meSignedIn } from '../test/mocks/auth';
import { server } from '../test/mocks/server';
import { buildTag, listTagsWith } from '../test/mocks/tags';
import { listTasksWith } from '../test/mocks/tasks';
import { listedTitles, renderWithProviders, screen, waitFor, within } from '../test/utils';

const NOT_ADDED = "Couldn't draft that, please add it manually";
const home = buildTag({ id: 'tag-home', name: 'Home', colour: 'green' });

async function renderList(...handlers: Parameters<typeof server.use>) {
  server.use(meSignedIn, listTagsWith([home]), ...handlers);
  renderWithProviders(<App />, { route: '/' });
  await screen.findByLabelText('Quick add with AI');
}

/** Confirm answers 201 with the task the draft becomes, and records what it was sent. */
function confirmCreating(task: Task) {
  return http.post('/api/ai/drafts/:id/confirm', () =>
    HttpResponse.json({ task }, { status: 201 }),
  );
}

async function draftFrom(sentence: string) {
  await userEvent.type(screen.getByLabelText('Quick add with AI'), `${sentence}{Enter}`);
}

const card = () => screen.findByRole('region', { name: 'Draft task' });

describe('task list page: quick add', { timeout: 15000 }, () => {
  it('puts the Quick add with AI box above the normal add form (AC-17 DEC-342)', async () => {
    await renderList(listTasksWith([]));
    const box = screen.getByLabelText('Quick add with AI');
    const form = screen.getByLabelText('New task');
    expect(box.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows a ready draft as a preview card with title, date, priority and tags (AC-18)', async () => {
    const draft = buildDraft({
      title: 'Pay rent',
      dueDate: '2026-12-04',
      priority: 'high',
      tagIds: [home.id],
    });
    await renderList(listTasksWith([]), quickAddReturning(draft));
    await draftFrom('pay rent friday, high priority, home');
    const preview = within(await card());
    expect(preview.getByRole('heading', { name: 'Pay rent' })).toBeInTheDocument();
    expect(preview.getByText('Due Dec 4, 2026')).toBeInTheDocument();
    expect(preview.getByText('High priority')).toBeInTheDocument();
    expect(preview.getByText('Home')).toBeInTheDocument();
    expect(screen.getByText('Draft ready')).toBeInTheDocument();
  });

  it('shows Drafting... while the draft is out and makes the box inert (AC-17 DEC-342)', async () => {
    const slow = quickAddSlow(buildDraft({ title: 'Pay rent' }));
    await renderList(listTasksWith([]), slow.handler);
    await draftFrom('pay rent');
    expect(await screen.findByText('Drafting...')).toBeInTheDocument();
    expect(screen.getByLabelText('Quick add with AI')).toBeDisabled();
    slow.release();
    await card();
    expect(screen.queryByText('Drafting...')).not.toBeInTheDocument();
  });

  it('warns that a draft looks like an existing task and names it, Confirm still works (AC-18 DEC-347)', async () => {
    const existing = buildTask({ id: 'old', title: 'Pay the rent' });
    const draft = buildDraft({ title: 'Pay rent', possibleDuplicateOf: 'old' });
    await renderList(listTasksWith([existing]), quickAddReturning(draft));
    await draftFrom('pay rent');
    await card();
    expect(screen.getByText('Looks like an existing task: Pay the rent')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('adds the confirmed task at the top of the list with no refetch and opens feedback (AC-10 AC-19 DEC-346)', async () => {
    const existing = buildTask({ title: 'Existing' });
    const saved = buildTask({ id: 'new', title: 'Pay rent' });
    const draft = buildDraft({ title: 'Pay rent' });
    await renderList(listTasksWith([existing]), quickAddReturning(draft), confirmCreating(saved));
    await screen.findByText('Existing');
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(listedTitles()).toEqual(['Pay rent', 'Existing']));
    expect(screen.queryByRole('region', { name: 'Draft task' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'How was the draft?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Quick add with AI')).toHaveValue('');
  });

  it('counts a confirmed overdue task in the overdue badge (AC-10 DEC-346)', async () => {
    const saved = buildTask({ id: 'late', title: 'Late rent', dueDate: '2000-01-01' });
    const draft = buildDraft({ title: 'Late rent', dueDate: '2000-01-01' });
    await renderList(listTasksWith([]), quickAddReturning(draft), confirmCreating(saved));
    await draftFrom('late rent');
    expect(screen.queryByRole('button', { name: '1 overdue' })).not.toBeInTheDocument();
    await userEvent.click(within(await card()).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('button', { name: '1 overdue' })).toBeInTheDocument();
  });

  it('confirms with no edits from the card and sends the sentence and date once (AC-1 AC-10)', async () => {
    const draft = buildDraft({ title: 'Pay rent' });
    await renderList(
      listTasksWith([]),
      quickAddReturning(draft),
      confirmCreating(buildTask({ title: 'Pay rent' })),
    );
    const sent = recordAiRequests();
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Confirm' }));
    await screen.findByRole('region', { name: 'How was the draft?' });
    expect(sent.map((request) => request.path)).toEqual([
      '/api/ai/quick-add',
      `/api/ai/drafts/${draft.id}/confirm`,
    ]);
    expect(sent[0].body).toMatchObject({ text: 'pay rent' });
    expect(sent[1].body).toEqual({});
  });

  it('edits through the normal form, confirms with edits and keeps the draft tags (AC-19 DEC-323)', async () => {
    const draft = buildDraft({ title: 'Pay rent', priority: 'high', tagIds: [home.id] });
    const saved = buildTask({
      id: 'new',
      title: 'Pay the rent',
      priority: 'low',
      tags: [{ id: home.id, name: home.name, colour: home.colour }],
    });
    await renderList(listTasksWith([]), quickAddReturning(draft), confirmCreating(saved));
    const sent = recordAiRequests();
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Edit' }));
    const editor = within(screen.getByRole('form', { name: 'Edit draft' }));
    expect(editor.getByLabelText('Draft title')).toHaveValue('Pay rent');
    expect(editor.getByText('Home')).toBeInTheDocument();
    await userEvent.clear(editor.getByLabelText('Draft title'));
    await userEvent.type(editor.getByLabelText('Draft title'), 'Pay the rent');
    await userEvent.selectOptions(editor.getByLabelText('Draft priority'), 'low');
    await userEvent.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(listedTitles()).toEqual(['Pay the rent']));
    const confirm = sent.find((request) => request.path.endsWith('/confirm'));
    expect(confirm?.body).toEqual({
      edits: { title: 'Pay the rent', dueDate: null, priority: 'low' },
    });
    expect(within(screen.getByRole('listitem')).getByText('Home')).toBeInTheDocument();
  });

  it('Cancel in the editor returns to the card without a request (AC-19)', async () => {
    await renderList(listTasksWith([]), quickAddReturning(buildDraft({ title: 'Pay rent' })));
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Edit' }));
    const sent = recordAiRequests();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await card()).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Edit draft' })).not.toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('discards a draft, adds nothing and opens feedback (AC-11 AC-19)', async () => {
    const draft = buildDraft({ title: 'Pay rent' });
    await renderList(listTasksWith([]), quickAddReturning(draft), discardDraftReturning(draft));
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByRole('region', { name: 'How was the draft?' })).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByText('Draft discarded.')).toBeInTheDocument();
  });

  it('shows the fallback for a needs_human draft, keeps the sentence and focuses the add form (AC-21 DEC-345)', async () => {
    await renderList(listTasksWith([]), quickAddReturning(buildDraft({ status: 'needs_human' })));
    await draftFrom('gibberish');
    expect(await screen.findByText(NOT_ADDED)).toBeInTheDocument();
    expect(screen.getByLabelText('Quick add with AI')).toHaveValue('gibberish');
    await waitFor(() => expect(screen.getByLabelText('New task')).toHaveFocus());
    expect(screen.queryByRole('region', { name: 'Draft task' })).not.toBeInTheDocument();
  });

  it('still adds a task by hand after the fallback (AC-21)', async () => {
    const saved = buildTask({ id: 'hand', title: 'Pay rent' });
    await renderList(
      listTasksWith([]),
      quickAddReturning(buildDraft({ status: 'needs_human' })),
      http.post('/api/tasks', () => HttpResponse.json({ task: saved }, { status: 201 })),
    );
    await draftFrom('gibberish');
    await screen.findByText(NOT_ADDED);
    await userEvent.type(screen.getByLabelText('New task'), 'Pay rent{Enter}');
    await waitFor(() => expect(listedTitles()).toEqual(['Pay rent']));
  });

  it('shows the same fallback for a 500 from the assistant endpoint (AC-33 DEC-345)', async () => {
    await renderList(listTasksWith([]), quickAddFails(500));
    await draftFrom('pay rent');
    expect(await screen.findByText(NOT_ADDED)).toBeInTheDocument();
    expect(screen.getByLabelText('Quick add with AI')).toHaveValue('pay rent');
  });

  it('shows the same fallback for a 404 from the assistant endpoint (DEC-345)', async () => {
    await renderList(listTasksWith([]), quickAddFails(404));
    await draftFrom('pay rent');
    expect(await screen.findByText(NOT_ADDED)).toBeInTheDocument();
  });

  it('shows the same fallback for a network failure (DEC-345)', async () => {
    await renderList(
      listTasksWith([]),
      http.post('/api/ai/quick-add', () => HttpResponse.error()),
    );
    await draftFrom('pay rent');
    expect(await screen.findByText(NOT_ADDED)).toBeInTheDocument();
  });

  it('says the draft was already added on a 409 and closes the card (AC-10)', async () => {
    await renderList(
      listTasksWith([]),
      quickAddReturning(buildDraft({ title: 'Pay rent' })),
      confirmDraftRefused(409),
    );
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('That draft was already added.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Draft task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('shows the fallback and closes the card when the draft is gone, a 404 (AC-14 DEC-345)', async () => {
    await renderList(
      listTasksWith([]),
      quickAddReturning(buildDraft({ title: 'Pay rent' })),
      confirmDraftRefused(404),
    );
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(NOT_ADDED)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Draft task' })).not.toBeInTheDocument();
  });

  it('closes the card on a refused discard, a 409 (AC-11)', async () => {
    await renderList(
      listTasksWith([]),
      quickAddReturning(buildDraft({ title: 'Pay rent' })),
      discardDraftRefused(409),
    );
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('That draft was already added.')).toBeInTheDocument();
  });

  it('shows the slow-down message on a 429 and keeps the sentence (DEC-321)', async () => {
    await renderList(listTasksWith([]), quickAddRateLimited);
    await draftFrom('pay rent');
    expect(await screen.findByText(AI_MESSAGES.rateLimited)).toBeInTheDocument();
    expect(screen.getByLabelText('Quick add with AI')).toHaveValue('pay rent');
    await waitFor(() => expect(screen.getByLabelText('Quick add with AI')).toHaveFocus());
  });

  it("shows the server's words when the sentence is refused and keeps it (AC-1)", async () => {
    await renderList(listTasksWith([]), quickAddInvalid());
    await draftFrom('x');
    expect(await screen.findByText(AI_MESSAGES.text)).toBeInTheDocument();
    expect(screen.getByLabelText('Quick add with AI')).toHaveValue('x');
  });

  it('sends nothing for a whitespace-only sentence (DEC-344)', async () => {
    await renderList(listTasksWith([]));
    const sent = recordAiRequests();
    await userEvent.type(screen.getByLabelText('Quick add with AI'), '   {Enter}');
    expect(screen.getByRole('button', { name: 'Draft task' })).toBeDisabled();
    expect(sent).toEqual([]);
  });
});

describe('task list page: quick-add feedback', { timeout: 15000 }, () => {
  async function confirmedDraft(draft: Draft = buildDraft({ title: 'Pay rent' })) {
    await renderList(
      listTasksWith([]),
      quickAddReturning(draft),
      confirmCreating(buildTask({ title: draft.title })),
    );
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Confirm' }));
    await screen.findByRole('region', { name: 'How was the draft?' });
    return draft;
  }

  it('sends good on thumbs up, thanks the person and closes the prompt (AC-20 DEC-348)', async () => {
    const draft = await confirmedDraft();
    server.use(feedbackStored);
    const sent = recordAiRequests();
    await userEvent.click(screen.getByRole('button', { name: 'Good draft' }));
    expect(await screen.findByText('Thanks for the feedback.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'How was the draft?' })).not.toBeInTheDocument();
    expect(sent).toEqual([
      { method: 'POST', path: `/api/ai/drafts/${draft.id}/feedback`, body: { verdict: 'good' } },
    ]);
  });

  it('sends bad with the correction from the thumbs-down form (AC-20 DEC-348)', async () => {
    const draft = await confirmedDraft(buildDraft({ title: 'Pay rent', priority: 'medium' }));
    server.use(feedbackStored);
    const sent = recordAiRequests();
    await userEvent.click(screen.getByRole('button', { name: 'Bad draft' }));
    await userEvent.selectOptions(screen.getByLabelText('Correct priority'), 'high');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Home' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Thanks for the feedback.');
    expect(sent).toEqual([
      {
        method: 'POST',
        path: `/api/ai/drafts/${draft.id}/feedback`,
        body: {
          verdict: 'bad',
          correct: { title: 'Pay rent', dueDate: null, priority: 'high', tagIds: [home.id] },
        },
      },
    ]);
  });

  it('gives feedback after a discard too (AC-20)', async () => {
    const draft = buildDraft({ title: 'Pay rent' });
    await renderList(listTasksWith([]), quickAddReturning(draft), discardDraftReturning(draft));
    await draftFrom('pay rent');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Discard' }));
    server.use(feedbackStored);
    await userEvent.click(await screen.findByRole('button', { name: 'Bad draft' }));
    expect(screen.getByText('What should it have been?')).toBeInTheDocument();
  });

  it('shows a non-blocking message when feedback fails and keeps the task added (AC-20)', async () => {
    await confirmedDraft();
    server.use(feedbackFails(500));
    await userEvent.click(screen.getByRole('button', { name: 'Good draft' }));
    expect(
      await screen.findByText('Could not send your feedback. Your task is not affected.'),
    ).toBeInTheDocument();
    expect(listedTitles()).toEqual(['Pay rent']);
  });

  it('dismisses the prompt with no request (AC-20 DEC-348)', async () => {
    await confirmedDraft();
    const sent = recordAiRequests();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('region', { name: 'How was the draft?' })).not.toBeInTheDocument();
    expect(sent).toEqual([]);
  });
});

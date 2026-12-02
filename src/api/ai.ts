import { apiFetch } from './client';
import { toTask } from './tasks';
import type { ConfirmEdits, Draft, DraftRead, FeedbackBody, FeedbackRecord, Task } from './types';

const draftPath = (id: string) => `/ai/drafts/${encodeURIComponent(id)}`;

/**
 * POST /api/ai/quick-add (EP-AI-01). Resolves with the draft: `ready`, or `needs_human` when the
 * assistant could not produce a reliable one (still a 200). A draft can take about 30 s, so no
 * client-side deadline is set here; only the caller's signal ends the wait early.
 */
export async function quickAdd(text: string, today: string, signal?: AbortSignal): Promise<Draft> {
  const { draft } = await apiFetch<{ draft: Draft }>('/ai/quick-add', {
    method: 'POST',
    body: { text, today },
    signal,
  });
  return draft;
}

/** POST /api/ai/drafts/:id/confirm (EP-AI-02). Saves the task (the edits applied first) and resolves with it. */
export async function confirmDraft(
  id: string,
  edits?: ConfirmEdits,
  signal?: AbortSignal,
): Promise<{ task: Task }> {
  const { task } = await apiFetch<{ task: Parameters<typeof toTask>[0] }>(
    `${draftPath(id)}/confirm`,
    { method: 'POST', body: edits === undefined ? {} : { edits }, signal },
  );
  return { task: toTask(task) };
}

/** POST /api/ai/drafts/:id/discard (EP-AI-03). No body; resolves with the discarded draft. */
export async function discardDraft(id: string, signal?: AbortSignal): Promise<Draft> {
  const { draft } = await apiFetch<{ draft: Draft }>(`${draftPath(id)}/discard`, {
    method: 'POST',
    signal,
  });
  return draft;
}

/** POST /api/ai/drafts/:id/feedback (EP-AI-04). Resolves with the stored feedback. */
export async function sendFeedback(
  id: string,
  body: FeedbackBody,
  signal?: AbortSignal,
): Promise<FeedbackRecord> {
  const { feedback } = await apiFetch<{ feedback: FeedbackRecord }>(`${draftPath(id)}/feedback`, {
    method: 'POST',
    body,
    signal,
  });
  return feedback;
}

/** GET /api/ai/drafts/:id (EP-AI-05). The draft with its created task id and feedback. */
export async function getDraft(id: string, signal?: AbortSignal): Promise<DraftRead> {
  const { draft } = await apiFetch<{ draft: DraftRead }>(draftPath(id), { signal });
  return draft;
}

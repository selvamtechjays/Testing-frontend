import { http, HttpResponse } from 'msw';
import { onTestFinished } from 'vitest';
import type { Draft, FeedbackBody, Task } from '../../api/types';
import { server } from './server';

/** The refusal messages exactly as the server words them (plan section 3). */
export const AI_MESSAGES = {
  text: 'Type a sentence of 1 to 500 characters.',
  rateLimited: "You're adding quickly. Try again in a minute.",
  draftGone: 'Draft not found.',
  conflict: 'That draft was already added or discarded.',
} as const;

const refusal = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });

/** POST /api/ai/quick-add answering with this draft (200, also for needs_human). */
export const quickAddReturning = (draft: Draft) =>
  http.post('/api/ai/quick-add', () => HttpResponse.json({ draft }));

/** POST /api/ai/quick-add refused with the server's 400 for the sentence. */
export const quickAddInvalid = (message: string = AI_MESSAGES.text) =>
  http.post('/api/ai/quick-add', () =>
    refusal(400, 'VALIDATION', 'Check the highlighted field.', { text: message }),
  );

/** POST /api/ai/quick-add refused with 429 RATE_LIMITED and a Retry-After header. */
export const quickAddRateLimited = http.post('/api/ai/quick-add', () =>
  HttpResponse.json(
    { error: { code: 'RATE_LIMITED', message: AI_MESSAGES.rateLimited } },
    { status: 429, headers: { 'Retry-After': '60' } },
  ),
);

/** POST /api/ai/quick-add answering with a bare status (404, 500, ...). */
export const quickAddFails = (status = 500) =>
  http.post('/api/ai/quick-add', () => refusal(status, 'INTERNAL', 'Something went wrong.'));

/** POST /api/ai/quick-add whose answer waits until `release` is called (a slow draft). */
export function quickAddSlow(draft: Draft) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const handler = http.post('/api/ai/quick-add', async () => {
    await gate;
    return HttpResponse.json({ draft });
  });
  return { handler, release: () => release() };
}

/** POST /api/ai/drafts/:id/confirm answering 201 with this task. */
export const confirmDraftReturning = (task: Task) =>
  http.post('/api/ai/drafts/:id/confirm', () => HttpResponse.json({ task }, { status: 201 }));

/** POST /api/ai/drafts/:id/confirm refused: 409 CONFLICT, 404 NOT_FOUND or any other status. */
export const confirmDraftRefused = (status: number) => {
  if (status === 409) {
    return http.post('/api/ai/drafts/:id/confirm', () =>
      refusal(409, 'CONFLICT', AI_MESSAGES.conflict),
    );
  }
  const code = status === 404 ? 'NOT_FOUND' : 'INTERNAL';
  const message = status === 404 ? AI_MESSAGES.draftGone : 'Something went wrong.';
  return http.post('/api/ai/drafts/:id/confirm', () => refusal(status, code, message));
};

/** POST /api/ai/drafts/:id/discard answering 200 with the draft marked discarded. */
export const discardDraftReturning = (draft: Draft) =>
  http.post('/api/ai/drafts/:id/discard', () =>
    HttpResponse.json({ draft: { ...draft, status: 'discarded' } }),
  );

/** POST /api/ai/drafts/:id/discard refused: 409 CONFLICT, 404 NOT_FOUND or any other status. */
export const discardDraftRefused = (status: number) => {
  const codes: Record<number, string> = { 409: 'CONFLICT', 404: 'NOT_FOUND' };
  const code = codes[status] ?? 'INTERNAL';
  return http.post('/api/ai/drafts/:id/discard', () => refusal(status, code, 'Refused.'));
};

/** POST /api/ai/drafts/:id/feedback answering 201 with the stored feedback. */
export const feedbackStored = http.post('/api/ai/drafts/:id/feedback', async ({ request }) => {
  const body = (await request.json()) as FeedbackBody;
  return HttpResponse.json(
    {
      feedback: {
        id: 'feedback-1',
        verdict: body.verdict,
        correct: body.correct ?? null,
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    },
    { status: 201 },
  );
});

/** POST /api/ai/drafts/:id/feedback refused with a status (409 CONFLICT, 500, ...). */
export const feedbackFails = (status = 500) =>
  http.post('/api/ai/drafts/:id/feedback', () =>
    refusal(status, status === 409 ? 'CONFLICT' : 'INTERNAL', 'Refused.'),
  );

/** GET /api/ai/drafts/:id answering with this draft read. */
export const getDraftReturning = (draft: Record<string, unknown>) =>
  http.get('/api/ai/drafts/:id', () => HttpResponse.json({ draft }));

/** One AI request the page sent: its method, path and parsed JSON body. */
export interface AiRequest {
  method: string;
  path: string;
  body: unknown;
}

/**
 * Records every /api/ai request sent during the current test, oldest first. Lets a test prove
 * what the frontend sent (the sentence, the edits), not only what the stand-in answered.
 */
export function recordAiRequests(): AiRequest[] {
  const sent: AiRequest[] = [];
  const listener = ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/ai/')) return;
    const clone = request.clone();
    void clone
      .json()
      .catch(() => undefined)
      .then((body: unknown) => sent.push({ method: request.method, path: url.pathname, body }));
  };
  server.events.on('request:start', listener);
  onTestFinished(() => {
    server.events.removeListener('request:start', listener);
  });
  return sent;
}

import { useCallback, useEffect, useReducer, useRef } from 'react';
import { confirmDraft, discardDraft, quickAdd, sendFeedback as postFeedback } from '../api/ai';
import { ApiError, isSessionEnd } from '../api/client';
import {
  ERROR_CODES,
  type ConfirmEdits,
  type Draft,
  type FeedbackBody,
  type Task,
} from '../api/types';
import { copy } from '../copy';
import { localToday } from '../lib/localDate';

/** Where the quick-add flow stands (DEC-343). `feedback` is the prompt after a confirm or discard. */
export type QuickAddPhase =
  'idle' | 'drafting' | 'ready' | 'needs_human' | 'confirming' | 'discarding' | 'feedback' | 'done';

/** A one-off message that outlives the phase it came from. */
export type QuickAddNotice = 'none' | 'rateLimited' | 'invalidText' | 'alreadyAdded' | 'thanks';

export type FeedbackStatus = 'idle' | 'sending' | 'failed';

export interface QuickAddState {
  phase: QuickAddPhase;
  /** The sentence in the box; kept when a draft cannot be made. */
  text: string;
  draft: Draft | null;
  /** The draft-mode form is open in place of the card. */
  editing: boolean;
  /** How the draft ended, for the feedback prompt. */
  outcome: 'confirmed' | 'discarded' | null;
  notice: QuickAddNotice;
  /** The server's own words for a refused sentence. */
  detail: string | null;
  feedback: FeedbackStatus;
}

const INITIAL: QuickAddState = {
  phase: 'idle',
  text: '',
  draft: null,
  editing: false,
  outcome: null,
  notice: 'none',
  detail: null,
  feedback: 'idle',
};

export type QuickAddAction =
  | { type: 'text'; text: string }
  | { type: 'draftStarted' }
  | { type: 'drafted'; draft: Draft }
  | { type: 'refused'; notice: QuickAddNotice; detail?: string }
  | { type: 'fallback' }
  | { type: 'edit'; editing: boolean }
  | { type: 'requestStarted'; phase: 'confirming' | 'discarding' }
  | { type: 'reopened' }
  | { type: 'settled'; outcome: 'confirmed' | 'discarded' }
  | { type: 'closed' }
  | { type: 'feedbackStarted' }
  | { type: 'feedbackFailed' }
  | { type: 'feedbackFinished'; thanks: boolean };

const CLOSED: Partial<QuickAddState> = { draft: null, editing: false, outcome: null };

type Handlers = {
  [K in QuickAddAction['type']]: (
    s: QuickAddState,
    a: Extract<QuickAddAction, { type: K }>,
  ) => QuickAddState;
};

const handlers: Handlers = {
  text: (s, a) => ({ ...s, text: a.text }),
  draftStarted: (s) => ({ ...s, ...CLOSED, phase: 'drafting', notice: 'none', detail: null }),
  drafted: (s, a) => ({ ...s, phase: 'ready', draft: a.draft }),
  refused: (s, a) => ({ ...s, phase: 'idle', notice: a.notice, detail: a.detail ?? null }),
  fallback: (s) => ({ ...s, ...CLOSED, phase: 'needs_human' }),
  edit: (s, a) => ({ ...s, editing: a.editing }),
  requestStarted: (s, a) => ({ ...s, phase: a.phase }),
  reopened: (s) => ({ ...s, phase: 'ready' }),
  settled: (s, a) => ({
    ...s,
    phase: 'feedback',
    text: '',
    editing: false,
    outcome: a.outcome,
    feedback: 'idle',
  }),
  closed: (s) => ({ ...s, ...CLOSED, phase: 'idle', text: '', notice: 'alreadyAdded' }),
  feedbackStarted: (s) => ({ ...s, feedback: 'sending' }),
  feedbackFailed: (s) => ({ ...s, feedback: 'failed' }),
  feedbackFinished: (s, a) => ({
    ...s,
    ...CLOSED,
    phase: 'done',
    feedback: 'idle',
    notice: a.thanks ? 'thanks' : 'none',
  }),
};

/** Pure transition function; exported so every transition can be tested without a screen. */
export function quickAddReducer(state: QuickAddState, action: QuickAddAction): QuickAddState {
  const handle = handlers[action.type] as (s: QuickAddState, a: QuickAddAction) => QuickAddState;
  return handle(state, action);
}

const IN_FLIGHT: ReadonlySet<QuickAddPhase> = new Set(['drafting', 'confirming', 'discarding']);

/** True while a request is out: the box and the card are inert (DEC-342). */
export const isQuickAddBusy = (phase: QuickAddPhase) => IN_FLIGHT.has(phase);

const PHASE_MESSAGE: Partial<Record<QuickAddPhase, string>> = {
  drafting: copy.quickAddDrafting,
  ready: copy.quickAddReady,
  needs_human: copy.quickAddCouldNot,
};

const NOTICE_MESSAGE: Record<Exclude<QuickAddNotice, 'none' | 'invalidText'>, string> = {
  rateLimited: copy.quickAddRateLimited,
  alreadyAdded: copy.quickAddAlreadyAdded,
  thanks: copy.quickAddThanks,
};

const ERROR_NOTICES: ReadonlySet<QuickAddNotice> = new Set(['rateLimited', 'invalidText']);

/** What the live region says now, and whether it is a problem (shown as one, in words too). */
export function quickAddMessage(state: QuickAddState): { text: string; isError: boolean } {
  const { phase, notice } = state;
  let text = PHASE_MESSAGE[phase] ?? '';
  if (phase === 'feedback') {
    text = state.outcome === 'confirmed' ? copy.quickAddConfirmed : copy.quickAddDiscarded;
  }
  if (notice === 'invalidText') text = state.detail ?? copy.quickAddInvalidText;
  else if (notice !== 'none') text = NOTICE_MESSAGE[notice];
  return { text, isError: phase === 'needs_human' || ERROR_NOTICES.has(notice) };
}

const isConflict = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.code === ERROR_CODES.conflict);

/** How a refused or failed quick-add maps to a screen state (DEC-345, DEC-321). */
function draftFailure(error: unknown): QuickAddAction {
  if (error instanceof ApiError) {
    if (error.status === 429 || error.code === ERROR_CODES.rateLimited) {
      return { type: 'refused', notice: 'rateLimited' };
    }
    if (error.status === 400 && error.fields.text) {
      return { type: 'refused', notice: 'invalidText', detail: error.fields.text };
    }
    if (isSessionEnd(error)) return { type: 'refused', notice: 'none' };
  }
  return { type: 'fallback' };
}

/** How a refused confirm or discard maps to a screen state: 409 closes the card, 401 leaves it. */
function settleFailure(error: unknown): QuickAddAction {
  if (isConflict(error)) return { type: 'closed' };
  if (isSessionEnd(error)) return { type: 'reopened' };
  return { type: 'fallback' };
}

interface QuickAddOptions {
  /** Puts the confirmed task in the list through the normal add bookkeeping (DEC-346). */
  adopt: (task: Task) => void;
}

type Dispatch = (action: QuickAddAction) => void;
type Begin = () => AbortSignal;

/** One AbortController for the flow: a new request cancels the last, unmounting cancels it too. */
function useBegin(): { begin: Begin; cancel: () => void } {
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const begin = useCallback(() => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    return next.signal;
  }, []);
  const cancel = useCallback(() => controller.current?.abort(), []);
  return { begin, cancel };
}

function useSubmit(state: QuickAddState, dispatch: Dispatch, begin: Begin) {
  return useCallback(async () => {
    const text = state.text.trim();
    if (text === '' || isQuickAddBusy(state.phase)) return;
    const signal = begin();
    dispatch({ type: 'draftStarted' });
    try {
      const draft = await quickAdd(text, localToday(), signal);
      if (signal.aborted) return;
      dispatch(draft.status === 'ready' ? { type: 'drafted', draft } : { type: 'fallback' });
    } catch (error) {
      if (!signal.aborted) dispatch(draftFailure(error));
    }
  }, [state.text, state.phase, begin, dispatch]);
}

function useDraftActions(
  state: QuickAddState,
  dispatch: Dispatch,
  begin: Begin,
  adopt: QuickAddOptions['adopt'],
) {
  const { draft, phase } = state;
  const confirm = useCallback(
    async (edits?: ConfirmEdits) => {
      if (!draft || phase !== 'ready') return;
      const signal = begin();
      dispatch({ type: 'requestStarted', phase: 'confirming' });
      try {
        const { task } = await confirmDraft(draft.id, edits, signal);
        if (signal.aborted) return;
        adopt(task);
        dispatch({ type: 'settled', outcome: 'confirmed' });
      } catch (error) {
        if (!signal.aborted) dispatch(settleFailure(error));
      }
    },
    [draft, phase, begin, adopt, dispatch],
  );
  const discard = useCallback(async () => {
    if (!draft || phase !== 'ready') return;
    const signal = begin();
    dispatch({ type: 'requestStarted', phase: 'discarding' });
    try {
      await discardDraft(draft.id, signal);
      if (!signal.aborted) dispatch({ type: 'settled', outcome: 'discarded' });
    } catch (error) {
      if (!signal.aborted) dispatch(settleFailure(error));
    }
  }, [draft, phase, begin, dispatch]);
  return { confirm, discard };
}

function useFeedbackActions(
  state: QuickAddState,
  dispatch: Dispatch,
  begin: Begin,
  cancel: () => void,
) {
  const { draft, phase, feedback } = state;
  const sendFeedback = useCallback(
    async (body: FeedbackBody) => {
      if (!draft || phase !== 'feedback' || feedback === 'sending') return;
      const signal = begin();
      dispatch({ type: 'feedbackStarted' });
      try {
        await postFeedback(draft.id, body, signal);
        if (!signal.aborted) dispatch({ type: 'feedbackFinished', thanks: true });
      } catch (error) {
        if (signal.aborted) return;
        // A 409 means this draft already has feedback: nothing more to ask.
        const conflict = isConflict(error);
        dispatch(
          conflict ? { type: 'feedbackFinished', thanks: false } : { type: 'feedbackFailed' },
        );
      }
    },
    [draft, phase, feedback, begin, dispatch],
  );
  const dismissFeedback = useCallback(() => {
    cancel();
    dispatch({ type: 'feedbackFinished', thanks: false });
  }, [cancel, dispatch]);
  return { sendFeedback, dismissFeedback };
}

/**
 * The quick-add flow as one reducer (DEC-343). It owns its AbortController: a new request
 * cancels the one before, unmounting cancels the last, and a late answer is ignored.
 */
export function useQuickAdd({ adopt }: QuickAddOptions) {
  const [state, dispatch] = useReducer(quickAddReducer, INITIAL);
  const { begin, cancel } = useBegin();
  const submit = useSubmit(state, dispatch, begin);
  const drafts = useDraftActions(state, dispatch, begin, adopt);
  const feedback = useFeedbackActions(state, dispatch, begin, cancel);
  const setText = useCallback((text: string) => dispatch({ type: 'text', text }), []);
  const startEdit = useCallback(() => dispatch({ type: 'edit', editing: true }), []);
  const cancelEdit = useCallback(() => dispatch({ type: 'edit', editing: false }), []);
  return { state, setText, submit, startEdit, cancelEdit, ...drafts, ...feedback };
}

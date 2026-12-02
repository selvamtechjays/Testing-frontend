import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ConfirmEdits, Draft, FeedbackBody, Tag, TaskPriority } from '../api/types';
import { copy, PRIORITY_OPTIONS } from '../copy';
import { isBeyondMax, maxDueDate } from '../lib/localDate';
import { TASK_TAG_LIMIT } from '../tasks/tagLimits';
import { clampTitle, validateTitle } from '../validation/title';
import { Button } from './Button';
import { SelectField } from './SelectField';
import { TextField } from './TextField';
import './FeedbackPrompt.css';

interface FeedbackPromptProps {
  /** The draft that was just confirmed or discarded; the correction form starts from its values. */
  draft: Draft;
  /** The user's tags, for the correction's checklist. */
  tags: Tag[];
  /** The user's calendar date, which sets the furthest due date the correction accepts. */
  today: string;
  /** A send is out, or the last one failed (a non-blocking message; the confirm stands). */
  status: 'idle' | 'sending' | 'failed';
  onSend: (body: FeedbackBody) => void;
  onDismiss: () => void;
}

/** A thumb drawn from the text colour; the button's name carries the meaning, not the picture. */
function Thumb({ down }: { down: boolean }) {
  return (
    <svg
      className={down ? 'feedback-thumb feedback-thumb--down' : 'feedback-thumb'}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2 10h4v11H2zM8 21h9a2 2 0 0 0 2-1.5l1.5-7A2 2 0 0 0 18.5 10H14V5a2 2 0 0 0-2-2l-4 7z"
        fill="currentColor"
      />
    </svg>
  );
}

interface CorrectionState {
  title: string;
  dueDate: string;
  priority: TaskPriority;
  tagIds: string[];
}

/** The correction form's fields, starting from what the draft held. */
function useCorrection(draft: Draft) {
  const [value, setValue] = useState<CorrectionState>({
    title: draft.title,
    dueDate: draft.dueDate ?? '',
    priority: draft.priority,
    tagIds: draft.tagIds,
  });
  const set = <K extends keyof CorrectionState>(key: K, next: CorrectionState[K]) =>
    setValue((was) => ({ ...was, [key]: next }));
  const toggleTag = (id: string) =>
    set(
      'tagIds',
      value.tagIds.includes(id) ? value.tagIds.filter((t) => t !== id) : [...value.tagIds, id],
    );
  return { value, set, toggleTag };
}

interface FormProps extends FeedbackPromptProps {
  sending: boolean;
}

type Correction = ReturnType<typeof useCorrection>;

/** The tag checklist: at most 5 can be ticked, so the rest are disabled once 5 are. */
function TagChecklist({ tags, correction }: { tags: Tag[]; correction: Correction }) {
  const { value, toggleTag } = correction;
  const full = value.tagIds.length >= TASK_TAG_LIMIT;
  return (
    <fieldset className="feedback-tags">
      <legend>{copy.feedbackTagsLegend}</legend>
      {tags.map((tag) => {
        const checked = value.tagIds.includes(tag.id);
        return (
          <label key={tag.id} className="feedback-tag">
            <input
              type="checkbox"
              checked={checked}
              disabled={!checked && full}
              onChange={() => toggleTag(tag.id)}
            />
            {tag.name}
          </label>
        );
      })}
    </fieldset>
  );
}

interface FieldsProps {
  correction: Correction;
  max: string;
  titleError?: string;
  onTitleEdited: () => void;
}

/** Title, due date and priority of the correction. */
function CorrectionFields({ correction, max, titleError, onTitleEdited }: FieldsProps) {
  const { value, set } = correction;
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  const tooFar = value.dueDate !== '' && isBeyondMax(value.dueDate, max);
  return (
    <>
      <TextField
        id="feedback-title"
        label={copy.feedbackTitleLabel}
        value={value.title}
        onChange={(text) => {
          onTitleEdited();
          set('title', clampTitle(text).value);
        }}
        error={titleError}
        inputRef={titleRef}
        autoComplete="off"
      />
      <TextField
        id="feedback-due"
        label={copy.feedbackDueDateLabel}
        type="date"
        value={value.dueDate}
        max={max}
        onChange={(date) => set('dueDate', date)}
        error={tooFar ? copy.dueDateTooFar : undefined}
      />
      <SelectField
        id="feedback-priority"
        label={copy.feedbackPriorityLabel}
        value={value.priority}
        options={PRIORITY_OPTIONS}
        onChange={(priority) => set('priority', priority)}
      />
    </>
  );
}

/** "What should it have been?": title, due date, priority and a tag checklist, then Send. */
function CorrectionForm({ draft, tags, today, onSend, onDismiss, sending }: FormProps) {
  const correction = useCorrection(draft);
  const { value } = correction;
  const [titleError, setTitleError] = useState<string | undefined>();
  const max = maxDueDate(today);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const check = validateTitle(value.title);
    if (!check.ok) return setTitleError(copy.titleMissing);
    if (value.dueDate !== '' && isBeyondMax(value.dueDate, max)) return;
    const correct: ConfirmEdits = {
      title: check.title,
      dueDate: value.dueDate === '' ? null : value.dueDate,
      priority: value.priority,
      tagIds: value.tagIds,
    };
    onSend({ verdict: 'bad', correct });
  };

  return (
    <form className="feedback-form" onSubmit={submit} noValidate>
      <p className="feedback-question">{copy.feedbackQuestion}</p>
      <CorrectionFields
        correction={correction}
        max={max}
        titleError={titleError}
        onTitleEdited={() => setTitleError(undefined)}
      />
      <TagChecklist tags={tags} correction={correction} />
      <div className="feedback-actions">
        <Button type="submit" disabled={sending}>
          {copy.feedbackSend}
        </Button>
        <Button variant="quiet" onClick={onDismiss}>
          {copy.feedbackDismiss}
        </Button>
      </div>
    </form>
  );
}

/**
 * Shown after a confirm or discard (DEC-348): thumbs up sends "good"; thumbs down opens the
 * correction form and sends "bad" with it. Optional and dismissable. A failed send shows a
 * non-blocking line and never undoes the confirm. The prompt takes focus when it appears, because
 * the button that was pressed has just gone.
 */
export function FeedbackPrompt(props: FeedbackPromptProps) {
  const { status, onSend, onDismiss } = props;
  const [correcting, setCorrecting] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const sending = status === 'sending';
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label={copy.feedbackGroupLabel}
      className="card feedback-prompt"
    >
      {correcting ? (
        <CorrectionForm {...props} sending={sending} />
      ) : (
        <div className="feedback-thumbs">
          <Button
            variant="secondary"
            aria-label={copy.feedbackGood}
            disabled={sending}
            onClick={() => onSend({ verdict: 'good' })}
          >
            <Thumb down={false} />
          </Button>
          <Button
            variant="secondary"
            aria-label={copy.feedbackBad}
            disabled={sending}
            onClick={() => setCorrecting(true)}
          >
            <Thumb down />
          </Button>
          <Button variant="quiet" onClick={onDismiss}>
            {copy.feedbackDismiss}
          </Button>
        </div>
      )}
      {status === 'failed' ? <p className="feedback-failed">{copy.feedbackFailed}</p> : null}
    </section>
  );
}

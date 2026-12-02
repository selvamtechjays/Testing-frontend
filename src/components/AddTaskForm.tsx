import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import type { NewTask } from '../api/tasks';
import type { TaskPriority, TaskTag } from '../api/types';
import { copy, PRIORITY_OPTIONS } from '../copy';
import { isBeyondMax, maxDueDate } from '../lib/localDate';
import { clampTitle, validateTitle } from '../validation/title';
import { Button } from './Button';
import { SelectField } from './SelectField';
import { TagChips } from './TagChips';
import { TextField } from './TextField';
import './AddTaskForm.css';

const DEFAULT_PRIORITY: TaskPriority = 'medium';

/** The task to add; a date left empty is not sent at all. */
const newTask = (title: string, dueDate: string, priority: TaskPriority): NewTask =>
  dueDate === '' ? { title, priority } : { title, dueDate, priority };

function dateErrorText(tooFar: boolean, incomplete: boolean): string | undefined {
  if (tooFar) return copy.dueDateTooFar;
  return incomplete ? copy.dueDateIncomplete : undefined;
}

/** The optional date box: its text, what is wrong with it, and a way to check it at submit. */
function useDueDateField(max: string, initial = '') {
  const [dueDate, setDueDate] = useState(initial);
  const [incomplete, setIncomplete] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  // A typed date past the limit is refused here, whatever the box's own max does.
  const tooFar = dueDate !== '' && isBeyondMax(dueDate, max);
  const change = (raw: string) => {
    setDueDate(raw);
    setIncomplete(false);
  };
  const reset = () => change('');
  // A half-typed date reads as empty, so it would be added with no date: ask for the rest instead.
  const refuseHalfTyped = () => {
    const half = dueDate === '' && ref.current?.validity.badInput === true;
    if (half) setIncomplete(true);
    return half;
  };
  return {
    dueDate,
    ref,
    tooFar,
    error: dateErrorText(tooFar, incomplete),
    change,
    reset,
    refuseHalfTyped,
  };
}

/** What a draft's fields hold when its form opens (draft mode, DEC-323). */
export interface DraftInitial {
  title: string;
  dueDate: string | null;
  priority: TaskPriority;
}

/** What Save hands back in draft mode: a cleared date is an explicit null. */
export interface DraftValues {
  title: string;
  dueDate: string | null;
  priority: TaskPriority;
}

interface AddTaskFormProps {
  /** Normal mode: the task to add. Unused in draft mode. */
  onAdd?: (task: NewTask) => void;
  /** The user's calendar date, which sets the furthest due date the box accepts. */
  today: string;
  /** Draft mode applies only when this is passed (DEC-323); without it nothing here changes. */
  initial?: DraftInitial;
  /** Draft mode: the draft's tags, shown as read-only chips because the form has no tag field. */
  readOnlyTags?: TaskTag[];
  /** Draft mode: Save calls this (which confirms the draft) instead of `onAdd`. */
  onSubmitOverride?: (values: DraftValues) => void;
  /** Draft mode: Cancel goes back to the card. */
  onCancel?: () => void;
  /** Draft mode: a request is out, so Save and Cancel are disabled. */
  busy?: boolean;
  /** Lets the page move focus to the title box (after a draft could not be made). */
  inputRef?: RefObject<HTMLInputElement | null>;
}

/** The title box and its limit message. */
function useTitleField(initial: string) {
  const [value, setValue] = useState(initial);
  const [limitMessage, setLimitMessage] = useState<string | undefined>();
  const change = (raw: string) => {
    const { value: clamped, truncated } = clampTitle(raw);
    setValue(clamped);
    setLimitMessage(truncated ? copy.titleTooLong : undefined);
  };
  const reset = () => {
    setValue('');
    setLimitMessage(undefined);
  };
  return { value, limitMessage, change, reset };
}

/** Ids and visible labels per mode: a draft editor beside the normal form must not share names. */
function fieldNames(draftMode: boolean) {
  if (draftMode) {
    return {
      title: { id: 'draft-task', label: copy.draftTitleLabel },
      due: { id: 'draft-task-due', label: copy.draftDueDateLabel },
      priority: { id: 'draft-task-priority', label: copy.draftPriorityLabel },
    };
  }
  return {
    title: { id: 'new-task', label: copy.newTaskLabel },
    due: { id: 'new-task-due', label: copy.dueDateLabel },
    priority: { id: 'new-task-priority', label: copy.priorityLabel },
  };
}

/** The three fields' state, and the focus that goes with the mode. */
function useTaskFields({ initial, today, inputRef }: AddTaskFormProps) {
  const draftMode = initial !== undefined;
  const title = useTitleField(initial?.title ?? '');
  const [priority, setPriority] = useState<TaskPriority>(initial?.priority ?? DEFAULT_PRIORITY);
  const ownRef = useRef<HTMLInputElement>(null);
  const titleRef = inputRef ?? ownRef;
  const max = maxDueDate(today);
  const date = useDueDateField(max, initial?.dueDate ?? '');
  // The editor opens with the cursor in the title, where the person came to change something.
  useEffect(() => {
    if (draftMode) titleRef.current?.focus();
  }, [draftMode, titleRef]);
  return { draftMode, title, priority, setPriority, titleRef, max, date };
}

type TaskFields = ReturnType<typeof useTaskFields>;

/** Enter or the button: add the task, or in draft mode hand the values to Save's callback. */
function useSubmit(props: AddTaskFormProps, fields: TaskFields) {
  const { onAdd, onSubmitOverride } = props;
  const { draftMode, title, priority, setPriority, titleRef, date } = fields;
  return (event: FormEvent) => {
    event.preventDefault();
    const check = validateTitle(title.value);
    if (!check.ok || date.tooFar || date.refuseHalfTyped()) return;
    if (draftMode) {
      onSubmitOverride?.({
        title: check.title,
        dueDate: date.dueDate === '' ? null : date.dueDate,
        priority,
      });
      return;
    }
    onAdd?.(newTask(check.title, date.dueDate, priority));
    title.reset();
    date.reset();
    setPriority(DEFAULT_PRIORITY);
    titleRef.current?.focus();
  };
}

/** Draft mode only: the draft's tags as read-only chips (the form has no tag field). */
function DraftTags({ tags }: { tags: TaskTag[] }) {
  if (tags.length === 0) return null;
  return (
    <div className="add-task-draft-tags" role="group" aria-label={copy.draftTagsLabel}>
      <TagChips tags={tags} />
    </div>
  );
}

/**
 * Title, an optional due date and a priority (Medium preselected), then Add. Enter in any field or
 * the button submits; empty title adds nothing; input stops at 200. Skipping the date and priority
 * still adds in one step. Both extra fields reset after an add.
 *
 * With `initial` it is the draft editor (DEC-323): fields pre-filled, the draft's tags as read-only
 * chips, Save hands the values to `onSubmitOverride`, Cancel returns to the card.
 */
export function AddTaskForm(props: AddTaskFormProps) {
  const { readOnlyTags = [], onCancel, busy = false } = props;
  const fields = useTaskFields(props);
  const submit = useSubmit(props, fields);
  const { draftMode, title, date, priority, setPriority } = fields;
  const names = fieldNames(draftMode);
  return (
    <form
      className="card add-task-form"
      onSubmit={submit}
      noValidate
      aria-label={draftMode ? copy.draftFormLabel : undefined}
    >
      <div className="add-task-title">
        <TextField
          id={names.title.id}
          label={names.title.label}
          value={title.value}
          onChange={title.change}
          error={title.limitMessage}
          autoComplete="off"
          inputRef={fields.titleRef}
        />
      </div>
      <TextField
        id={names.due.id}
        label={names.due.label}
        type="date"
        value={date.dueDate}
        max={fields.max}
        onChange={date.change}
        error={date.error}
        inputRef={date.ref}
        className="add-task-date"
      />
      <SelectField
        id={names.priority.id}
        label={names.priority.label}
        value={priority}
        options={PRIORITY_OPTIONS}
        onChange={setPriority}
      />
      {draftMode ? <DraftTags tags={readOnlyTags} /> : null}
      <Button type="submit" className="add-task-submit" disabled={busy}>
        {draftMode ? copy.saveButton : copy.addTask}
      </Button>
      {draftMode ? (
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {copy.cancelButton}
        </Button>
      ) : null}
    </form>
  );
}

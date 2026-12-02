import { useEffect, useRef } from 'react';
import type { Draft, Tag } from '../api/types';
import { copy } from '../copy';
import { formatDueDate } from '../lib/localDate';
import { tagsForIds } from '../tasks/taskState';
import { Button } from './Button';
import { TagChips } from './TagChips';
import './DraftPreviewCard.css';

interface DraftPreviewCardProps {
  draft: Draft;
  /** The user's tags; the chips take their colour and name from here. */
  tags: Tag[];
  /** The title of the pending task the draft looks like, when it is in the loaded list. */
  duplicateTitle: string | null;
  onConfirm: () => void;
  onEdit: () => void;
  onDiscard: () => void;
  /** A request is out: every button is disabled. */
  busy: boolean;
}

/**
 * What the assistant worked out, before anything is saved: title, due date, priority, tags, and a
 * warning when it looks like an existing task (which never blocks Confirm, DEC-347). The card takes
 * focus when it appears so the next Tab reaches Confirm; it does not put focus on Confirm itself,
 * so a held Enter from the box cannot confirm by accident.
 */
export function DraftPreviewCard({
  draft,
  tags,
  duplicateTitle,
  onConfirm,
  onEdit,
  onDiscard,
  busy,
}: DraftPreviewCardProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const duplicate = draft.possibleDuplicateOf !== null;
  return (
    <section ref={ref} tabIndex={-1} aria-label={copy.draftCardLabel} className="card draft-card">
      <h2 className="draft-card-title">{draft.title}</h2>
      <p className="draft-card-meta">
        <span>
          {draft.dueDate === null ? copy.draftNoDueDate : copy.dueOn(formatDueDate(draft.dueDate))}
        </span>
        <span>{copy.priorityWord(draft.priority)}</span>
      </p>
      <div className="draft-card-tags">
        <TagChips tags={tagsForIds(tags, draft.tagIds)} />
      </div>
      {duplicate ? (
        <p className="draft-card-warning">
          {duplicateTitle === null ? copy.draftDuplicate : copy.draftDuplicateNamed(duplicateTitle)}
        </p>
      ) : null}
      <div className="draft-card-actions">
        <Button variant="primary" onClick={onConfirm} disabled={busy}>
          {copy.draftConfirm}
        </Button>
        <Button variant="secondary" onClick={onEdit} disabled={busy}>
          {copy.draftEdit}
        </Button>
        <Button variant="quiet" onClick={onDiscard} disabled={busy}>
          {copy.draftDiscard}
        </Button>
      </div>
    </section>
  );
}

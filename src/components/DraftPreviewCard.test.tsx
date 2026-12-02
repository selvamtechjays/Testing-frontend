// tier: component
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Draft } from '../api/types';
import { buildDraft } from '../test/builders/draft';
import { buildTag } from '../test/mocks/tags';
import { DraftPreviewCard } from './DraftPreviewCard';

const HOME = buildTag({ id: 'tag-home', name: 'Home', colour: 'green' });
const WORK = buildTag({ id: 'tag-work', name: 'Work', colour: 'blue' });

function setup(draft: Draft, overrides: { duplicateTitle?: string | null; busy?: boolean } = {}) {
  const handlers = { onConfirm: vi.fn(), onEdit: vi.fn(), onDiscard: vi.fn() };
  render(
    <DraftPreviewCard
      draft={draft}
      tags={[HOME, WORK]}
      duplicateTitle={overrides.duplicateTitle ?? null}
      busy={overrides.busy ?? false}
      {...handlers}
    />,
  );
  return handlers;
}

describe('DraftPreviewCard', () => {
  it('shows the title, due date, priority and tag chips with the tags colour (AC-18)', () => {
    setup(
      buildDraft({
        title: 'Pay rent',
        dueDate: '2026-12-04',
        priority: 'high',
        tagIds: [HOME.id],
      }),
    );
    const card = within(screen.getByRole('region', { name: 'Draft task' }));
    expect(card.getByRole('heading', { name: 'Pay rent' })).toBeInTheDocument();
    expect(card.getByText('Due Dec 4, 2026')).toBeInTheDocument();
    expect(card.getByText('High priority')).toBeInTheDocument();
    expect(card.getByText('Home')).toHaveClass('tag-chip--green');
  });

  it('says No due date when the draft has none (AC-18)', () => {
    setup(buildDraft({ dueDate: null }));
    expect(screen.getByText('No due date')).toBeInTheDocument();
  });

  it('shows no tag chips for a draft without tags (AC-18)', () => {
    setup(buildDraft({ tagIds: [] }));
    expect(document.querySelector('.tag-chip')).toBeNull();
  });

  it('warns that it looks like an existing task and names it when loaded (AC-18 DEC-347)', () => {
    setup(buildDraft({ possibleDuplicateOf: 'task-9' }), { duplicateTitle: 'Pay the rent' });
    expect(screen.getByText('Looks like an existing task: Pay the rent')).toBeInTheDocument();
  });

  it('warns without a title when the task is not in the loaded list (AC-18 DEC-347)', () => {
    setup(buildDraft({ possibleDuplicateOf: 'task-9' }), { duplicateTitle: null });
    expect(screen.getByText('Looks like an existing task')).toBeInTheDocument();
  });

  it('shows no warning when there is no possible duplicate (AC-18)', () => {
    setup(buildDraft({ possibleDuplicateOf: null }));
    expect(screen.queryByText(/Looks like an existing task/)).not.toBeInTheDocument();
  });

  it('keeps Confirm available next to the duplicate warning (DEC-347)', () => {
    setup(buildDraft({ possibleDuplicateOf: 'task-9' }), { duplicateTitle: 'Pay the rent' });
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('calls the matching handler for Confirm, Edit and Discard (AC-19)', async () => {
    const handlers = setup(buildDraft());
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(handlers.onConfirm).toHaveBeenCalledTimes(1);
    expect(handlers.onEdit).toHaveBeenCalledTimes(1);
    expect(handlers.onDiscard).toHaveBeenCalledTimes(1);
  });

  it('disables all three buttons while a request is in flight (AC-19)', () => {
    setup(buildDraft(), { busy: true });
    for (const name of ['Confirm', 'Edit', 'Discard']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });

  it('takes focus itself, not Confirm, so the next Tab reaches Confirm (DEC-349)', async () => {
    setup(buildDraft());
    expect(screen.getByRole('region', { name: 'Draft task' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus();
  });

  it('reaches Confirm, Edit and Discard in that order by keyboard (DEC-349)', async () => {
    setup(buildDraft());
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Discard' })).toHaveFocus();
  });
});

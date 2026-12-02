// tier: component
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { TaskTag } from '../api/types';
import { AddTaskForm, type DraftInitial } from './AddTaskForm';

const TODAY = '2026-12-02';
const INITIAL: DraftInitial = { title: 'Pay rent', dueDate: '2026-12-04', priority: 'high' };
const TAGS: TaskTag[] = [
  { id: 't1', name: 'Home', colour: 'green' },
  { id: 't2', name: 'Work', colour: 'blue' },
];

function setupDraft(overrides: { busy?: boolean; initial?: DraftInitial; tags?: TaskTag[] } = {}) {
  const onSubmitOverride = vi.fn();
  const onCancel = vi.fn();
  const onAdd = vi.fn();
  render(
    <AddTaskForm
      onAdd={onAdd}
      today={TODAY}
      initial={overrides.initial ?? INITIAL}
      readOnlyTags={overrides.tags ?? TAGS}
      onSubmitOverride={onSubmitOverride}
      onCancel={onCancel}
      busy={overrides.busy}
    />,
  );
  return { onSubmitOverride, onCancel, onAdd };
}

describe('AddTaskForm in draft mode (DEC-323)', () => {
  it('pre-fills the title, due date and priority from the draft (AC-19)', () => {
    setupDraft();
    expect(screen.getByLabelText('Draft title')).toHaveValue('Pay rent');
    expect(screen.getByLabelText('Draft due date')).toHaveValue('2026-12-04');
    expect(screen.getByLabelText('Draft priority')).toHaveValue('high');
  });

  it('opens with the cursor in the title (AC-19)', () => {
    setupDraft();
    expect(screen.getByLabelText('Draft title')).toHaveFocus();
  });

  it('shows the draft tags as read-only chips with no tag control (AC-19)', () => {
    setupDraft();
    const group = within(screen.getByRole('group', { name: 'Tags from the draft' }));
    expect(group.getByText('Home')).toBeInTheDocument();
    expect(group.getByText('Work')).toBeInTheDocument();
    expect(group.queryByRole('button')).not.toBeInTheDocument();
    expect(group.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows no tag group for a draft without tags (AC-19)', () => {
    setupDraft({ tags: [] });
    expect(screen.queryByRole('group', { name: 'Tags from the draft' })).not.toBeInTheDocument();
  });

  it('Save hands the unchanged values to the override and never to onAdd (AC-19)', async () => {
    const { onSubmitOverride, onAdd } = setupDraft();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmitOverride).toHaveBeenCalledWith({
      title: 'Pay rent',
      dueDate: '2026-12-04',
      priority: 'high',
    });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('Save hands over what the person changed, trimmed (AC-19)', async () => {
    const { onSubmitOverride } = setupDraft();
    const title = screen.getByLabelText('Draft title');
    await userEvent.clear(title);
    await userEvent.type(title, '  Pay the rent  ');
    await userEvent.selectOptions(screen.getByLabelText('Draft priority'), 'low');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmitOverride).toHaveBeenCalledWith({
      title: 'Pay the rent',
      dueDate: '2026-12-04',
      priority: 'low',
    });
  });

  it('sends a cleared due date as an explicit null (AC-19)', async () => {
    const { onSubmitOverride } = setupDraft();
    fireEvent.change(screen.getByLabelText('Draft due date'), { target: { value: '' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmitOverride).toHaveBeenCalledWith(expect.objectContaining({ dueDate: null }));
  });

  it('starts with no date for a draft that had none (AC-19)', () => {
    setupDraft({ initial: { ...INITIAL, dueDate: null } });
    expect(screen.getByLabelText('Draft due date')).toHaveValue('');
  });

  it('saves nothing for an empty title (AC-19)', async () => {
    const { onSubmitOverride } = setupDraft();
    await userEvent.clear(screen.getByLabelText('Draft title'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmitOverride).not.toHaveBeenCalled();
  });

  it('Cancel goes back without saving (AC-19)', async () => {
    const { onCancel, onSubmitOverride } = setupDraft();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmitOverride).not.toHaveBeenCalled();
  });

  it('disables Save and Cancel while a request is out (AC-19)', () => {
    setupDraft({ busy: true });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('keeps its names apart from the normal form so both can be on screen (AC-19)', () => {
    render(
      <>
        <AddTaskForm onAdd={vi.fn()} today={TODAY} />
        <AddTaskForm today={TODAY} initial={INITIAL} onSubmitOverride={vi.fn()} />
      </>,
    );
    expect(screen.getAllByLabelText('New task')).toHaveLength(1);
    expect(screen.getByRole('form', { name: 'Edit draft' })).toBeInTheDocument();
  });
});

describe('AddTaskForm without initial is unchanged (DEC-323 AC-19)', () => {
  it('has the normal labels, an Add button and no Cancel or tag chips (AC-19)', () => {
    render(<AddTaskForm onAdd={vi.fn()} today={TODAY} readOnlyTags={TAGS} />);
    expect(screen.getByLabelText('New task')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Tags from the draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Edit draft' })).not.toBeInTheDocument();
  });

  it('still adds through onAdd and ignores an override it was given (AC-19)', async () => {
    const onAdd = vi.fn();
    const onSubmitOverride = vi.fn();
    render(<AddTaskForm onAdd={onAdd} today={TODAY} onSubmitOverride={onSubmitOverride} />);
    await userEvent.type(screen.getByLabelText('New task'), 'Buy milk{Enter}');
    expect(onAdd).toHaveBeenCalledWith({ title: 'Buy milk', priority: 'medium' });
    expect(onSubmitOverride).not.toHaveBeenCalled();
  });

  it('does not take focus on mount the way the draft editor does (AC-19)', () => {
    render(<AddTaskForm onAdd={vi.fn()} today={TODAY} />);
    expect(screen.getByLabelText('New task')).not.toHaveFocus();
  });
});

// tier: component
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Draft } from '../api/types';
import { buildDraft } from '../test/builders/draft';
import { buildTag } from '../test/mocks/tags';
import { FeedbackPrompt } from './FeedbackPrompt';

const TODAY = '2026-12-02';
const TAGS = ['Home', 'Work', 'Errand', 'Bills', 'Health', 'Fun'].map((name) =>
  buildTag({ id: `tag-${name}`, name }),
);

function setup(
  options: { draft?: Draft; status?: 'idle' | 'sending' | 'failed'; tags?: typeof TAGS } = {},
) {
  const onSend = vi.fn();
  const onDismiss = vi.fn();
  const draft =
    options.draft ??
    buildDraft({
      title: 'Pay rent',
      dueDate: '2026-12-04',
      priority: 'high',
      tagIds: ['tag-Home'],
    });
  render(
    <FeedbackPrompt
      draft={draft}
      tags={options.tags ?? TAGS}
      today={TODAY}
      status={options.status ?? 'idle'}
      onSend={onSend}
      onDismiss={onDismiss}
    />,
  );
  return { onSend, onDismiss };
}

describe('FeedbackPrompt', () => {
  it('offers thumbs up and down with accessible names (AC-20 DEC-349)', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Good draft' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bad draft' })).toBeInTheDocument();
  });

  it('takes focus itself because the pressed button has gone (DEC-349)', () => {
    setup();
    expect(screen.getByRole('region', { name: 'How was the draft?' })).toHaveFocus();
  });

  it('sends a good verdict alone on thumbs up (AC-20 DEC-348)', async () => {
    const { onSend } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Good draft' }));
    expect(onSend).toHaveBeenCalledWith({ verdict: 'good' });
  });

  it('opens What should it have been? on thumbs down without sending yet (AC-20)', async () => {
    const { onSend } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Bad draft' }));
    expect(screen.getByText('What should it have been?')).toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('starts the correction from the draft and puts the cursor in the title (AC-20)', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Bad draft' }));
    expect(screen.getByLabelText('Correct title')).toHaveValue('Pay rent');
    expect(screen.getByLabelText('Correct title')).toHaveFocus();
    expect(screen.getByLabelText('Correct due date')).toHaveValue('2026-12-04');
    expect(screen.getByLabelText('Correct priority')).toHaveValue('high');
    expect(screen.getByRole('checkbox', { name: 'Home' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Work' })).not.toBeChecked();
  });

  it('sends bad with the corrected title, date, priority and tags (AC-20 AC-12)', async () => {
    const { onSend } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Bad draft' }));
    const title = screen.getByLabelText('Correct title');
    await userEvent.clear(title);
    await userEvent.type(title, '  Pay the rent ');
    await userEvent.selectOptions(screen.getByLabelText('Correct priority'), 'low');
    fireEvent.change(screen.getByLabelText('Correct due date'), { target: { value: '' } });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Home' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith({
      verdict: 'bad',
      correct: { title: 'Pay the rent', dueDate: null, priority: 'low', tagIds: ['tag-Work'] },
    });
  });

  it('refuses an empty corrected title and sends nothing (AC-20)', async () => {
    const { onSend } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Bad draft' }));
    await userEvent.clear(screen.getByLabelText('Correct title'));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a title.');
  });

  it('stops ticking a sixth tag once five are ticked (AC-20)', async () => {
    setup({ draft: buildDraft({ tagIds: TAGS.slice(0, 5).map((tag) => tag.id) }) });
    await userEvent.click(screen.getByRole('button', { name: 'Bad draft' }));
    expect(screen.getByRole('checkbox', { name: 'Fun' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Home' })).toBeEnabled();
  });

  it('dismisses from the thumbs and from the correction form (AC-20 DEC-348)', async () => {
    const { onDismiss } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await userEvent.click(screen.getByRole('button', { name: 'Bad draft' }));
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('disables the thumbs while a send is out (AC-20)', () => {
    setup({ status: 'sending' });
    expect(screen.getByRole('button', { name: 'Good draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bad draft' })).toBeDisabled();
  });

  it('shows a non-blocking message after a failed send and lets the person try again (AC-20)', async () => {
    const { onSend } = setup({ status: 'failed' });
    expect(
      screen.getByText('Could not send your feedback. Your task is not affected.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Good draft' }));
    expect(onSend).toHaveBeenCalledWith({ verdict: 'good' });
  });
});

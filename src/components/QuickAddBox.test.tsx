// tier: component
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { QuickAddBox } from './QuickAddBox';

interface HarnessProps {
  onSubmit?: () => void;
  busy?: boolean;
  message?: string;
  isError?: boolean;
  initial?: string;
}

/** The box with its text held by a parent, as the page holds it. */
function Harness({
  onSubmit = () => {},
  busy = false,
  message = '',
  isError = false,
  initial = '',
}: HarnessProps) {
  const [text, setText] = useState(initial);
  return (
    <QuickAddBox
      value={text}
      onChange={setText}
      onSubmit={onSubmit}
      busy={busy}
      message={message}
      isError={isError}
    />
  );
}

describe('QuickAddBox', () => {
  it('has a labelled input and a named submit button (AC-17 DEC-349)', () => {
    render(<Harness />);
    expect(screen.getByLabelText('Quick add with AI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Draft task' })).toBeInTheDocument();
  });

  it('submits on Enter with a sentence in the box (AC-17)', async () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText('Quick add with AI'), 'pay rent friday{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('submits when the button is pressed (AC-17)', async () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} initial="buy milk" />);
    await userEvent.click(screen.getByRole('button', { name: 'Draft task' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disables submit for empty and whitespace-only text and sends nothing on Enter (DEC-344)', async () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const button = screen.getByRole('button', { name: 'Draft task' });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Quick add with AI'), '   {Enter}');
    expect(button).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('stops the sentence at 500 characters with maxLength (DEC-344)', () => {
    render(<Harness />);
    expect(screen.getByLabelText('Quick add with AI')).toHaveAttribute('maxlength', '500');
  });

  it('is inert while a draft is being made (DEC-342)', () => {
    render(<Harness busy initial="buy milk" />);
    expect(screen.getByLabelText('Quick add with AI')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Draft task' })).toBeDisabled();
  });

  it('announces its message in a polite live region that is always mounted (DEC-349)', () => {
    const { rerender } = render(<Harness />);
    const region = document.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(region).toBeInTheDocument();
    expect(region).toHaveTextContent('');
    rerender(<Harness message="Drafting..." />);
    expect(document.querySelector('[aria-live="polite"]')).toBe(region);
    expect(region).toHaveTextContent('Drafting...');
  });

  it('marks a problem message as one, in words as well as tone (DEC-349)', () => {
    render(<Harness message="You're adding quickly. Try again in a minute." isError />);
    const region = screen.getByText("You're adding quickly. Try again in a minute.");
    expect(region).toHaveAttribute('data-tone', 'error');
  });

  it('does not take the status role the Undo message owns (DEC-349)', () => {
    render(<Harness message="Drafting..." />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

import type { FormEvent, Ref } from 'react';
import { copy } from '../copy';
import { Button } from './Button';
import { TextField } from './TextField';
import './QuickAddBox.css';

/** The sentence stops here; the server counts the same UTF-16 units and refuses more (DEC-344). */
export const QUICK_ADD_MAX_LENGTH = 500;

interface QuickAddBoxProps {
  value: string;
  onChange: (text: string) => void;
  /** Enter or the button: ask for a draft. Nothing is sent for empty or whitespace-only text. */
  onSubmit: () => void;
  /** A request is out: the box is inert (DEC-342). */
  busy: boolean;
  /** What the polite live region says; empty when there is nothing to say. */
  message: string;
  /** The message is a problem; it is also in words, never colour alone. */
  isError: boolean;
  inputRef?: Ref<HTMLInputElement>;
}

/**
 * "Quick add with AI": one labelled box above the add form. The live region is always mounted so a
 * change of text is announced; it is polite and carries no role="status" because the Undo message
 * owns that role on this page (DEC-349).
 */
export function QuickAddBox({
  value,
  onChange,
  onSubmit,
  busy,
  message,
  isError,
  inputRef,
}: QuickAddBoxProps) {
  const empty = value.trim() === '';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!empty && !busy) onSubmit();
  };
  return (
    <form className="card quick-add-box" onSubmit={submit} noValidate>
      <TextField
        id="quick-add"
        label={copy.quickAddLabel}
        value={value}
        onChange={onChange}
        maxLength={QUICK_ADD_MAX_LENGTH}
        disabled={busy}
        autoComplete="off"
        inputRef={inputRef}
        className="quick-add-field"
      />
      <Button type="submit" className="quick-add-submit" disabled={empty || busy}>
        {copy.quickAddSubmit}
      </Button>
      <p
        aria-live="polite"
        aria-atomic="true"
        className="quick-add-live"
        data-tone={isError ? 'error' : 'neutral'}
      >
        {message}
      </p>
    </form>
  );
}

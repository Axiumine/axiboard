// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text box with its send and cancel buttons: the answer to a question, the
// feedback for another build, the reason of a rejection.
import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { forgetTabState, useTabState } from './tab-state';

export interface ComposerProps {
  readonly projectId: string;
  /** Where the text is kept while the tab is drawn again: one composer, one slot. */
  readonly slot: string;
  readonly label: string;
  readonly submitLabel: string;
  /** What sending does, under the box. */
  readonly help?: string;
  readonly busy: boolean;
  readonly onSubmit: (text: string) => void;
  readonly onCancel: () => void;
}

const textKey = (slot: string): string => `composer:${slot}`;

/** The composer of `slot` was sent: its text is not kept. */
export function forgetComposer(projectId: string, slot: string): void {
  forgetTabState(projectId, textKey(slot));
}

export function Composer({ projectId, slot, label, submitLabel, help, busy, onSubmit, onCancel }: Readonly<ComposerProps>): ReactElement {
  const [text, setText] = useTabState(projectId, textKey(slot), '');
  const box = useRef<HTMLTextAreaElement | null>(null);
  const fresh = useRef(text === '');
  // A box the user just opened takes the focus and shows itself, so it is not missed below the buttons; one the page draws
  // again with the user's words in it leaves the focus where it is.
  useEffect(() => {
    if (!fresh.current || !box.current) return;
    box.current.focus();
    box.current.scrollIntoView({ block: 'nearest' });
  }, []);
  const cancel = (): void => {
    setText('');
    onCancel();
  };
  // Escape closes the box and keeps the words (the Cancel button drops them): the drawer behind it stays open.
  const closeOnEscape = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    onCancel();
  };
  return (
    <div className="fx-composer">
      <textarea ref={box} className="fx-composer-text" rows={3} aria-label={label} placeholder={label} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={closeOnEscape} />
      {help === undefined ? null : <div className="fx-hint fx-composer-help">{help}</div>}
      <div className="fx-composer-actions">
        <button type="button" className="fx-btn fx-btn-primary" disabled={busy || !text.trim()} onClick={() => onSubmit(text.trim())}>
          {submitLabel}
        </button>
        <button type="button" className="fx-btn" onClick={cancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

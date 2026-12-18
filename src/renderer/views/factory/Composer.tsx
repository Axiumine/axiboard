// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text box with its send and cancel buttons: the answer to a question, the
// feedback for another build, the reason of a rejection.
import { useState } from 'react';
import type { ReactElement } from 'react';

export interface ComposerProps {
  readonly label: string;
  readonly submitLabel: string;
  readonly busy: boolean;
  readonly onSubmit: (text: string) => void;
  readonly onCancel: () => void;
}

export function Composer({ label, submitLabel, busy, onSubmit, onCancel }: Readonly<ComposerProps>): ReactElement {
  const [text, setText] = useState('');
  return (
    <div className="fx-composer">
      <textarea className="fx-composer-text" rows={3} aria-label={label} placeholder={label} value={text} onChange={event => setText(event.target.value)} />
      <div className="fx-composer-actions">
        <button type="button" className="fx-btn fx-btn-primary" disabled={busy || !text.trim()} onClick={() => onSubmit(text.trim())}>{submitLabel}</button>
        <button type="button" className="fx-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

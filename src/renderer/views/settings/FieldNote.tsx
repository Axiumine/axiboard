// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The note after a setting's label: "Saved" for a moment, or why the change
// was refused (the element stays, empty, once it has timed out).
import * as React from 'react';
import type { FieldState } from './field-state';

export function FieldNote({ fields, slot }: Readonly<{ fields: FieldState; slot: string }>): React.ReactElement | null {
  const note = React.useSyncExternalStore(fields.subscribe, () => fields.noteOf(slot));
  return note ? (
    <span className={`settings-field-note${note.error ? ' error' : ''}`} role="status">
      {note.text}
    </span>
  ) : null;
}

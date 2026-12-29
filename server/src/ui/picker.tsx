// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One of a list with a field that filters it as it is written: the pick dialog and the command palette.
import { useState, type ReactNode } from 'react';
import type { Choice } from './contract';
import { DialogBox } from './dialog-box';
import { useKeys } from './hooks';
import { List, type ListRow } from './list';
import { TextField } from './text-field';

export interface PickerProps {
  readonly title: string;
  /** The choices for what is written. */
  readonly choicesFor: (query: string) => readonly Choice[];
  readonly initial?: string | undefined;
  readonly answer: (id: string | null) => void;
}

const rowOf = (choice: Choice): ListRow => ({
  title: choice.title,
  detail: choice.disabled ? `${choice.detail ?? ''} (unavailable)`.trim() : choice.detail,
  ...(choice.disabled ? { tone: 'muted' as const } : {}),
});

export function Picker({ title, choicesFor, initial, answer }: PickerProps): ReactNode {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(initial ?? null);
  const choices = choicesFor(query);
  // What is typed names what is meant: the cursor goes to the best match.
  const write = (next: string): void => {
    setQuery(next);
    setSelected(choicesFor(next).find((choice) => !choice.disabled)?.id ?? null);
  };
  const open = (choice: Choice): void => {
    if (!choice.disabled) answer(choice.id);
  };
  useKeys(true, [{ key: 'escape', label: 'cancel', run: () => answer(null) }]);
  return (
    <DialogBox title={title} height={Math.max(8, Math.min(20, choicesFor('').length + 3))}>
      <box flexDirection="row" flexShrink={0}>
        <TextField value={query} onChange={write} focused placeholder="Type to filter" />
      </box>
      <List items={choices} keyOf={(choice) => choice.id} row={rowOf} focused selected={selected} onSelect={(choice) => setSelected(choice.id)} onOpen={open} openOnClick empty="Nothing matches" />
    </DialogBox>
  );
}

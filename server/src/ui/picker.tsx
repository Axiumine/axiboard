// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One of a list with a field that filters it as it is written: the pick dialog and the command palette. What the chosen
// row says of itself and has no room for stands whole under the list.
import { useTerminalDimensions } from '@opentui/react';
import { useState, type ReactNode } from 'react';
import { useMissingClis } from '../views/sessions/cli-check';
import type { Choice } from './contract';
import { DialogBox, dialogWidth } from './dialog-box';
import { useKeys } from './hooks';
import { columnsOf, List, type ListRow } from './list';
import { Message } from './state';
import { TextField } from './text-field';

export interface PickerProps {
  readonly title: string;
  /** The choices for what is written. */
  readonly choicesFor: (query: string) => readonly Choice[];
  readonly initial?: string | undefined;
  readonly answer: (id: string | null) => void;
}

/** The word of a CLI that is chosen although a session of it would not start. */
const MISSING = 'not installed or not working';

/** A choice stands for itself alone: when it goes, no other takes the cursor, as one that stops or deletes could. */
const idOf = (choice: Choice): string => choice.id;
/** What it acts on, as the session of "Stop": it may change while the choice stays. */
const actsOn = (choice: Choice): string => choice.detail ?? '';

/** The columns of a dialog beside a title: its frame and the cursor's mark. */
const AROUND = 4 + 2;

/** What a row of such a CLI takes beside its detail: the dialog's frame, the cursor's mark, its title and a space. */
const beside = ({ title }: Choice): number => AROUND + columnsOf(title) + 1;

/** The title, ended by "…" where not even the widest dialog holds it. */
function fitted(title: string, room: number): string {
  if (columnsOf(title) <= room) return title;
  const letters = Array.from(title).slice(0, room * 2);
  while (letters.length && columnsOf(letters.join('')) >= room) letters.pop();
  return `${letters.join('')}…`;
}

/** `missing`: the choices that are CLIs which cannot start here, said in their own words; `width` is the dialog's. */
const rowOf =
  (missing: ReadonlySet<string>, width: number) =>
  (choice: Choice): ListRow => {
    const detail = choice.disabled ? `${choice.detail ?? ''} (unavailable)`.trim() : choice.detail;
    const title = fitted(choice.title, width - AROUND);
    if (!missing.has(choice.id)) return { title, detail, ...(choice.disabled ? { tone: 'muted' as const } : {}) };
    // The words that warn stay whole: what the choice says too goes where there is no room for both.
    const both = [MISSING, detail].filter(Boolean).join(' · ');
    return { title, detail: beside(choice) + columnsOf(both) <= width ? both : MISSING, tone: 'warning' };
  };

/** What the choice says of itself where a row of this width cuts it, else ''. */
function cutDetail(choice: Choice, width: number): string {
  const detail = choice.detail ?? '';
  return detail !== '' && beside(choice) + columnsOf(detail) > width ? detail : '';
}

export function Picker({ title, choicesFor, initial, answer }: PickerProps): ReactNode {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(initial ?? null);
  const choices = choicesFor(query);
  const all = choicesFor('');
  const missing = useMissingClis(all.map((choice) => choice.id));
  const screen = useTerminalDimensions();
  // Wide enough for every title, and for those words, on a screen that has the room.
  const least = Math.max(0, ...all.map((choice) => AROUND + columnsOf(choice.title)), ...all.filter((choice) => missing.has(choice.id)).map((choice) => beside(choice) + MISSING.length));
  // What is typed names what is meant: the cursor goes to the best match.
  const write = (next: string): void => {
    setQuery(next);
    setSelected(choicesFor(next).find((choice) => !choice.disabled)?.id ?? null);
  };
  const open = (choice: Choice): void => {
    if (!choice.disabled) answer(choice.id);
  };
  useKeys(true, [{ key: 'escape', label: 'cancel', run: () => answer(null) }]);
  const width = dialogWidth(screen.width, least);
  // The list starts on the first choice that can be taken.
  const chosen = choices.find((choice) => choice.id === selected) ?? choices.find((choice) => !choice.disabled);
  const said = chosen ? cutDetail(chosen, width) : '';
  // Two lines more for it, where some choice may need them: the box does not jump as the cursor moves.
  const more = all.some((choice) => cutDetail(choice, width) !== '') ? 2 : 0;
  return (
    <DialogBox title={title} height={Math.max(8, Math.min(20, all.length + 3)) + more} least={least}>
      <box flexDirection="row" flexShrink={0}>
        <TextField value={query} onChange={write} focused placeholder="Type to filter" />
      </box>
      <List items={choices} keyOf={idOf} kindOf={idOf} meansOf={actsOn} row={rowOf(missing, width)} focused selected={selected} onSelect={(choice) => setSelected(choice.id)} onOpen={open} openOnClick empty="Nothing matches" />
      {said ? <Message text={said} /> : null}
    </DialogBox>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is picked of a diff: a line, a hunk, or the range Shift and a drag reach from where they started, as on the
// desktop. What is picked belongs to the diff it was picked in: after a reload the same numbers are other lines.
import type { ParsedDiff } from '@axiboard/shared/git-diff-model';
import { linesBetween, NO_PICKS, toggleHunk, toggleLine, withLines, type DiffRow, type Picked } from '@axiboard/shared/git-staging';
import { useRef, useState } from 'react';
import { changeOf } from './line-rows';

export interface Picking {
  readonly parsed: ParsedDiff;
  readonly rows: readonly DiffRow[];
  readonly diffId: string;
  /** Why only the whole file can be staged, or null. */
  readonly reason: string | null;
}

/** A row's line in the diff: its key is a letter and that number. */
const lineOf = (row: DiffRow): number => Number(row.key.slice(1));

/** A range being picked: from where, over what was picked then, and whether it picks or drops. */
interface Span {
  /** The diff it was started in: in another one the same numbers are other lines. */
  readonly diffId: string;
  readonly anchor: number;
  readonly base: Picked;
  readonly on: boolean;
  /** The row it reached last, by its key: a cursor that went elsewhere starts a new one. */
  reached: string;
}

export interface Picks {
  readonly picked: Picked;
  readonly flip: (row: DiffRow) => void;
  readonly hunk: (row: DiffRow) => void;
  readonly clear: () => void;
  /** A press on a row; with `range`, from where the last one was. */
  readonly press: (row: DiffRow, range: boolean) => void;
  /** The pointer came to a row with the button down. */
  readonly drag: (row: DiffRow) => void;
  readonly release: () => void;
  /** Shift and a move: from `from` to `to`. */
  readonly extend: (from: DiffRow, to: DiffRow) => void;
}

function useInDiff(diffId: string): readonly [Picked, (change: (was: Picked) => Picked) => void] {
  const [held, setHeld] = useState<{ readonly diffId: string; readonly lines: Picked }>({ diffId: '', lines: NO_PICKS });
  const linesIn = (was: typeof held): Picked => (was.diffId === diffId ? was.lines : NO_PICKS);
  return [linesIn(held), (change) => setHeld((was) => ({ diffId, lines: change(linesIn(was)) }))];
}

type SetPicked = (change: (was: Picked) => Picked) => void;

/** The range under way: where it started, and how far it reaches. */
function useRange(picking: Picking | null, picked: Picked, setPicked: SetPicked) {
  const range = useRef<Span | null>(null);
  const diffId = picking?.diffId ?? '';
  const start = (row: DiffRow, on: boolean): Span => ({ diffId, anchor: lineOf(row), base: picked, on, reached: row.key });
  /** The range under way, unless the diff was read again since. */
  const current = (): Span | null => (range.current?.diffId === diffId ? range.current : null);
  const reach = (held: Span, row: DiffRow): void => {
    held.reached = row.key;
    // A row to reach is of a diff that was read.
    if (picking) setPicked(() => withLines(held.base, linesBetween(picking.parsed, held.anchor, lineOf(row)), held.on));
  };
  const flip = (row: DiffRow): void => {
    const change = changeOf(row);
    range.current = start(row, !change || !picked.has(change.index));
    if (change) setPicked((was) => toggleLine(was, change.index));
  };
  return { range, current, start, reach, flip };
}

export function usePicks(picking: Picking | null): Picks {
  const [picked, setPicked] = useInDiff(picking?.diffId ?? '');
  const { range, current, start, reach, flip } = useRange(picking, picked, setPicked);
  const down = useRef(false);
  return {
    picked,
    flip,
    hunk: (row) => {
      if (picking && row.kind !== 'meta') setPicked((was) => toggleHunk(picking.parsed, row.hunk, was));
    },
    clear: () => {
      range.current = null;
      setPicked(() => NO_PICKS);
    },
    press: (row, shift) => {
      down.current = true;
      const held = current();
      if (shift && held) reach(held, row);
      else flip(row);
    },
    drag: (row) => {
      const held = current();
      if (down.current && held) reach(held, row);
    },
    release: () => {
      down.current = false;
    },
    extend: (from, to) => {
      const held = current();
      const span = held?.reached === from.key ? held : start(from, true);
      range.current = span;
      reach(span, to);
    },
  };
}

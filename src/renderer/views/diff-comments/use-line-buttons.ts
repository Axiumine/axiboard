// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The + of the lines of a diff: one stop of Tab for all of them, the arrows from one to the next, Page Up and Page Down
// from hunk to hunk, or by some lines where there is no other, Home and End, Shift with them for more lines of a hunk, and Esc for one line again. One handler for
// the diff, as it may have thousands of lines.
import { useMemo, useState } from 'react';
import type { FocusEvent, KeyboardEvent, MouseEvent, SyntheticEvent } from 'react';
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import { elementOf } from '../../ui/event-target';
import { hunkOf, linesOf, spanOf, type Span } from './anchor';

export interface LineButtons {
  /** The line Tab stops at. */
  stop: number | undefined;
  /** The lines chosen with the keyboard. */
  chosen: Span | null;
  handlers: { onClick: (event: MouseEvent) => void; onFocus: (event: FocusEvent) => void; onKeyDown: (event: KeyboardEvent<HTMLElement>) => void };
}

/** The line of the + an event is on. */
function lineOf(event: SyntheticEvent): number | null {
  const line = elementOf(event.target)?.closest('.git-dl-add')?.closest<HTMLElement>('.git-dl')?.dataset.line;
  return line === undefined ? null : Number(line);
}

/** The lines that have a +, in order, and the first one of each hunk. */
interface Lines {
  order: readonly number[];
  starts: readonly number[];
}

const lineBy =
  (step: number) =>
  ({ order }: Lines, line: number): number | undefined =>
    order[order.indexOf(line) + step];
const hunkBy =
  (step: number) =>
  ({ starts }: Lines, line: number): number | undefined =>
    starts[starts.findLastIndex((one) => one <= line) + step];

/** How far Page Up and Page Down go in the first and in the last hunk, which may be all of a new file. */
const PAGE = 20;

/** Where each key goes from a line; undefined where there is none further. */
const MOVES: Partial<Record<string, (lines: Lines, line: number) => number | undefined>> = {
  ArrowUp: lineBy(-1),
  ArrowDown: lineBy(1),
  PageUp: (lines, line) => hunkBy(-1)(lines, line) ?? lineBy(-PAGE)(lines, line) ?? lines.order[0],
  PageDown: (lines, line) => hunkBy(1)(lines, line) ?? lineBy(PAGE)(lines, line) ?? lines.order.at(-1),
  Home: ({ order }) => order[0],
  End: ({ order }) => order.at(-1),
};

export function useLineButtons(parsed: ParsedDiff, start: (first: number, last: number) => void): LineButtons {
  const lines = useMemo(() => {
    const byHunk = parsed.hunks.map((hunk) => linesOf(hunk).map((line) => line.index));
    return { order: byHunk.flat(), starts: byHunk.flatMap((hunk) => hunk.slice(0, 1)) };
  }, [parsed]);
  const [range, setRange] = useState<{ anchor: number; active: number } | null>(null);
  // The diff may have changed since.
  const chosen = range ? spanOf(parsed, [range.anchor, range.active]) : null;
  const isChosen = (line: number): boolean => chosen !== null && line >= chosen.first && line <= chosen.last;

  const move = (event: KeyboardEvent<HTMLElement>, line: number, next: number | undefined): void => {
    event.preventDefault();
    event.stopPropagation();
    if (next === undefined || (event.shiftKey && hunkOf(parsed, next) !== hunkOf(parsed, line))) return;
    const from = range && isChosen(line) ? range.anchor : line;
    setRange({ anchor: event.shiftKey ? from : next, active: next });
    event.currentTarget.querySelector<HTMLElement>(`.git-dl[data-line="${next}"] .git-dl-add`)?.focus();
  };

  return {
    stop: chosen && range ? range.active : lines.order[0],
    chosen,
    handlers: {
      onClick: (event) => {
        const line = lineOf(event);
        if (line === null) return;
        const { first, last } = chosen && isChosen(line) ? chosen : { first: line, last: line };
        // The focus comes back to the last of them: its + then says what it would do, whichever way they were chosen.
        setRange({ anchor: first, active: last });
        start(first, last);
      },
      onFocus: (event) => {
        const line = lineOf(event);
        if (line === null) return;
        // As the range is now: an arrow changes it and then moves the focus.
        setRange((now) => (now && line >= Math.min(now.anchor, now.active) && line <= Math.max(now.anchor, now.active) ? now : { anchor: line, active: line }));
      },
      onKeyDown: (event) => {
        const line = lineOf(event);
        const goes = MOVES[event.key];
        if (line === null || event.metaKey || event.ctrlKey || event.altKey) return;
        if (goes) move(event, line, goes(lines, line));
        else if (event.key === 'Escape' && chosen && chosen.count > 1) {
          event.stopPropagation();
          setRange({ anchor: line, active: line });
        }
      },
    },
  };
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The + of the lines of a diff: one stop of Tab for all of them, the arrows from one to the next, Shift and the arrows
// for more lines of a hunk, and Esc for one line again. One handler for the diff, as it may have thousands of lines.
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

const STEPS: Partial<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 };

export function useLineButtons(parsed: ParsedDiff, start: (first: number, last: number) => void): LineButtons {
  const order = useMemo(() => parsed.hunks.flatMap((hunk) => linesOf(hunk).map((line) => line.index)), [parsed]);
  const [range, setRange] = useState<{ anchor: number; active: number } | null>(null);
  // The diff may have changed since.
  const chosen = range ? spanOf(parsed, [range.anchor, range.active]) : null;
  const isChosen = (line: number): boolean => chosen !== null && line >= chosen.first && line <= chosen.last;

  const move = (event: KeyboardEvent<HTMLElement>, line: number, step: number): void => {
    const next = order[order.indexOf(line) + step];
    event.preventDefault();
    event.stopPropagation();
    if (next === undefined || (event.shiftKey && hunkOf(parsed, next) !== hunkOf(parsed, line))) return;
    const from = range && isChosen(line) ? range.anchor : line;
    setRange({ anchor: event.shiftKey ? from : next, active: next });
    event.currentTarget.querySelector<HTMLElement>(`.git-dl[data-line="${next}"] .git-dl-add`)?.focus();
  };

  return {
    stop: chosen && range ? range.active : order[0],
    chosen,
    handlers: {
      onClick: (event) => {
        const line = lineOf(event);
        if (line === null) return;
        if (chosen && isChosen(line)) start(chosen.first, chosen.last);
        else start(line, line);
      },
      onFocus: (event) => {
        const line = lineOf(event);
        if (line === null) return;
        // As the range is now: an arrow changes it and then moves the focus.
        setRange((now) => (now && line >= Math.min(now.anchor, now.active) && line <= Math.max(now.anchor, now.active) ? now : { anchor: line, active: line }));
      },
      onKeyDown: (event) => {
        const line = lineOf(event);
        const step = STEPS[event.key];
        if (line === null || event.metaKey || event.ctrlKey || event.altKey) return;
        if (step !== undefined) move(event, line, step);
        else if (event.key === 'Escape' && chosen && chosen.count > 1) {
          event.stopPropagation();
          setRange({ anchor: line, active: line });
        }
      },
    },
  };
}

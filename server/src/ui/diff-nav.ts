// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Going through a diff: to the next change or file, and to the lines that hold what is looked for.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useRef, useState, type RefObject } from 'react';
import { matchesOf, stepLine, type DiffBlock } from './diff-model';

/** The lines kept above a change or a match, to read it in its place. */
const ABOVE = 2;

export interface Jump {
  readonly direction: 1 | -1;
  /** Lines to leave above the one gone to. */
  readonly above?: number | undefined;
  /** The line gone to last counts again: for words that are still being written. */
  readonly stay?: boolean | undefined;
  /** The line on the top row is where one is already: for files, as a diff opens with the name of the first there. */
  readonly pastTop?: boolean | undefined;
}

export interface DiffJumps {
  /** The line gone to, while the diff is the same. */
  readonly at: number | undefined;
  readonly jump: (lines: readonly number[], how: Jump) => void;
  /** Where one is: the line gone to last, or the top of the screen when the user scrolled since. */
  readonly from: () => number;
}

/** Where to look from: the line gone to last, or the top of the screen when the user scrolled since. */
function startOf(top: number, last: { line: number; top: number }, { direction, stay, pastTop }: Jump): number {
  if (top === last.top) return stay ? last.line - direction : last.line;
  return direction > 0 && !pastTop ? top - 1 : top;
}

export function useDiffJumps(box: RefObject<ScrollBoxRenderable | null>, blocks: readonly DiffBlock[]): DiffJumps {
  const [gone, setGone] = useState<{ line: number; of: readonly DiffBlock[] }>();
  const last = useRef({ line: 0, top: -1 });
  const jump = (lines: readonly number[], how: Jump): void => {
    const scroll = box.current;
    const line = scroll ? stepLine(lines, startOf(scroll.scrollTop, last.current, how), how.direction) : undefined;
    if (!scroll || line === undefined) {
      setGone(undefined);
      return;
    }
    scroll.scrollTo(Math.max(0, line - (how.above ?? 0)));
    last.current = { line, top: scroll.scrollTop };
    setGone({ line, of: blocks });
  };
  const from = (): number => {
    const top = box.current?.scrollTop ?? 0;
    return top === last.current.top ? last.current.line : top;
  };
  return { at: gone?.of === blocks ? gone.line : undefined, jump, from };
}

export interface DiffFind {
  /** null while nothing is looked for. */
  readonly query: string | null;
  /** The lines that hold it. */
  readonly found: ReadonlySet<number>;
  /** "2 of 5", "No results", or nothing with no words yet. */
  readonly count: string;
  readonly open: () => void;
  readonly close: () => void;
  readonly write: (query: string) => void;
  readonly step: (direction: 1 | -1) => void;
}

function countOf(query: string | null, lines: readonly number[], at: number | undefined): string {
  if (!query) return '';
  if (!lines.length) return 'No results';
  return `${lines.indexOf(at ?? -1) + 1 || '?'} of ${lines.length}`;
}

export function useDiffFind(blocks: readonly DiffBlock[], { at, jump }: DiffJumps): DiffFind {
  const [query, setQuery] = useState<string | null>(null);
  const lines = matchesOf(blocks, query ?? '');
  return {
    query,
    found: new Set(lines),
    count: countOf(query, lines, at),
    open: () => setQuery(''),
    close: () => {
      setQuery(null);
      // No line to go to: the mark goes with the find line.
      jump([], { direction: 1 });
    },
    write: (words) => {
      setQuery(words);
      jump(matchesOf(blocks, words), { direction: 1, above: ABOVE, stay: true });
    },
    step: (direction) => jump(lines, { direction, above: ABOVE }),
  };
}

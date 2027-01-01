// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of the find of one terminal: the query and its options, what it found and which match is marked. The
// history is read anew at each change and step, as the program may have written meanwhile.
import { isList } from '@axiboard/shared/is-record';
import type { SearchOptions } from '@axiboard/shared/text-search';
import { useRef, useState } from 'react';
import { preference, usePreference } from '../../ui/preferences';
import type { TerminalScreen } from '../../ui/terminal-screen';
import { countText, findIn, nearest, NOTHING, stepped, type Found, type Match, type Spot } from './find-model';
import { markSpan, placeOf, readLines, reveal, topOf } from './scrollback';

/** As the desktop keeps: what was searched, the latest last. */
const HISTORY = preference<string[]>('find.history', [], (stored) => (isList(stored) ? stored.filter((one) => typeof one === 'string') : undefined));
const HISTORY_LIMIT = 50;

export interface TerminalFind {
  readonly options: SearchOptions;
  readonly count: string;
  /** Why the query cannot be searched. */
  readonly error: string | null;
  /** The marked match is on the first row of the screen, where the bar stands. */
  readonly atTop: boolean;
  readonly change: (options: Partial<SearchOptions>) => void;
  readonly step: (direction: 1 | -1) => void;
  /** Earlier (-1) and later (1) searches, into the field. */
  readonly browse: (direction: 1 | -1) => void;
  /** The program wrote: the count follows, and what is on screen stays. */
  readonly refresh: () => void;
  readonly close: () => void;
}

interface Marked {
  found: Found;
  at: number;
  /** Where the marked match starts: rows and characters stay while the program writes under it. */
  spot: Spot | null;
  atTop: boolean;
}

const NONE: Marked = { found: NOTHING, at: -1, spot: null, atTop: false };

/** Whether some of a match is drawn on the first row. */
const onFirstRow = (screen: TerminalScreen, match: Match): boolean => match.row <= topOf(screen) && placeOf(match.line, match.end - 1).row >= topOf(screen);

/** Searches the history and marks the match that `pick` takes; `show` scrolls to it. */
function search(screen: TerminalScreen, options: SearchOptions, how: { pick: (found: Found) => number; show: boolean }): Marked {
  screen.unmark();
  if (!options.query) return NONE;
  const found = findIn(readLines(screen), options);
  const at = how.pick(found);
  const match = found.matches[at];
  if (!match) return { found, at: -1, spot: null, atTop: false };
  if (how.show) reveal(screen, match.row);
  markSpan(screen, match.line, match);
  return { found, at, spot: match, atTop: onFirstRow(screen, match) };
}

/** What Up and Down write in the field: the history, then the empty field past its newest. */
function browsed(list: readonly string[], at: number, direction: 1 | -1): { at: number; query: string } {
  const next = Math.max(0, Math.min(list.length, (at < 0 ? list.length : at) + direction));
  return { at: next, query: list[next] ?? '' };
}

export function useTerminalFind(screen: () => TerminalScreen | null): TerminalFind {
  const [history, setHistory] = usePreference(HISTORY);
  const [options, setOptions] = useState<SearchOptions>({ query: '' });
  const [marked, setMarked] = useState<Marked>(NONE);
  const latest = useRef({ options, marked, at: -1 });
  latest.current = { ...latest.current, options, marked };
  const run = (wanted: SearchOptions, pick: (found: Found, spot: Spot | null) => number, show = true): void => {
    const on = screen();
    if (!on) return;
    const next = search(on, wanted, { pick: (found) => pick(found, latest.current.marked.spot), show });
    latest.current = { ...latest.current, options: wanted, marked: next };
    setOptions(wanted);
    setMarked(next);
  };
  const remember = (): void => {
    const { query } = latest.current.options;
    if (query) setHistory([...history.filter((one) => one !== query), query].slice(-HISTORY_LIMIT));
  };
  const change = (given: Partial<SearchOptions>): void => run({ ...latest.current.options, ...given }, (found, spot) => nearest(found.matches, spot));
  return {
    options,
    count: countText(options.query, marked.found, marked.at),
    error: marked.found.error,
    atTop: marked.atTop,
    change: (given) => {
      latest.current.at = -1;
      change(given);
    },
    step: (direction) => {
      remember();
      run(latest.current.options, (found, spot) => stepped(found.matches, spot, direction));
    },
    browse: (direction) => {
      if (!history.length) return;
      const next = browsed(history, latest.current.at, direction);
      latest.current.at = next.at;
      change({ query: next.query });
    },
    refresh: () => run(latest.current.options, (found, spot) => nearest(found.matches, spot), false),
    close: () => {
      remember();
      screen()?.unmark();
      latest.current.at = -1;
      setMarked(NONE);
    },
  };
}

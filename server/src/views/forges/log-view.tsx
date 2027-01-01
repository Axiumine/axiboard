// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's log, as both forges show it:
//
//   const folding = useFolds();
//   <LogView rows={gitlabRows(text)} folding={folding} focused={focused} going={going} empty="No output yet" />
//   <ActionsLog text={wholeLogOfGitHubActions} focused={focused} />
//
// With the keyboard: the arrows, page keys, j k g G move; left and right go sideways; enter or space folds and unfolds,
// `e` unfolds all and `c` folds all; `t` shows the time of each line or not; `/` searches (enter or down the next hit,
// up the one before, escape closes); `f` keeps to the end of a log that still grows, or stops. While the search line is
// open it holds Escape. The colours are the log's own, of GitHub's too, and no other code of it is drawn.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useHoldsEscape, useKeys } from '../../ui/hooks';
import { preference, usePreference } from '../../ui/preferences';
import { Message } from '../../ui/state';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';
import { useCursor, type Cursor } from '../../ui/use-cursor';
import { LogLines, type Look } from './log-lines';
import { actionsRows, isOpen, OWN_FOLDS, searchRows, turn, visibleRows, type Fold, type Folds, type Found, type LogRow } from './log-model';

const TIMESTAMPS = preference<boolean>('logTimestamps', false, (stored) => (typeof stored === 'boolean' ? stored : undefined));

/** Whether each line shows its time, and how to turn it: remembered. */
export function useTimestamps(): readonly [boolean, () => void] {
  const [on, set] = usePreference(TIMESTAMPS);
  return [on, () => set(!on)];
}

export interface Folding {
  readonly folds: Folds;
  readonly turn: (id: string, fold: Fold) => void;
  /** Unfolds all, or folds all, what comes later too. */
  readonly all: (open: boolean) => void;
}

export function useFolds(): Folding {
  const [folds, setFolds] = useState<Folds>(OWN_FOLDS);
  return {
    folds,
    turn: (id, fold) => setFolds((was) => turn(was, id, fold)),
    all: (open) => setFolds({ base: open ? 'open' : 'folded', turned: new Map() }),
  };
}

interface Place {
  readonly cursor: Cursor<LogRow>;
  readonly following: boolean;
  readonly toggleFollow: () => void;
  /** Puts the cursor on a row, and stops following. */
  readonly jump: (id: string) => void;
}

interface PlaceOptions {
  readonly shown: readonly LogRow[];
  readonly focused: boolean;
  readonly going: boolean;
  readonly turnFold: (id: string, fold: Fold) => void;
}

/** The cursor of a log: while it follows, it stays on the last row, until it is moved up. A log that grows is followed,
 * also one that starts to grow while it is on screen; one that followed goes on to its last lines, which come after it
 * ends. */
function usePlace({ shown, focused, going, turnFold }: PlaceOptions): Place {
  const [at, setAt] = useState<string | null>(null);
  // null while the user has chosen nothing: then it follows a log that has grown.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const grew = useRef(going);
  grew.current ||= going;
  const follow = chosen ?? grew.current;
  const end = shown.at(-1)?.id ?? null;
  const cursor = useCursor<LogRow>({
    items: shown,
    keyOf: (row) => row.id,
    textOf: (row) => row.text,
    focused,
    selected: follow ? end : at,
    onSelect: (row) => {
      setAt(row.id);
      setChosen((was) => row.id === end && (going || (was ?? grew.current)));
    },
    onOpen: (row) => {
      if (row.fold) turnFold(row.id, row.fold);
    },
  });
  const jump = (id: string): void => {
    setChosen(false);
    setAt(id);
  };
  return { cursor, following: going && follow, toggleFollow: () => setChosen(!follow), jump };
}

interface Search {
  readonly query: string | null;
  readonly found: Found;
  /** The hit the cursor was last put on. */
  readonly hit: string | null;
  readonly setQuery: (query: string | null) => void;
  readonly setHit: (id: string) => void;
}

function useSearch(rows: readonly LogRow[], folds: Folds): Search {
  const [query, setQuery] = useState<string | null>(null);
  const [hit, setHit] = useState<string | null>(null);
  const found = useMemo(() => searchRows(rows, folds, query ?? ''), [rows, folds, query]);
  return { query, found, hit, setQuery, setHit };
}

interface Finder {
  readonly rows: readonly LogRow[];
  readonly folds: Folds;
  readonly search: Search;
  readonly place: Place;
}

function go({ search, place }: Finder, id: string | undefined): void {
  if (id === undefined) return;
  search.setHit(id);
  place.jump(id);
}

/** What is written is searched at once: the cursor goes to the first hit from where it is. */
function write(finder: Finder, query: string): void {
  const { rows, folds, search, place } = finder;
  const here = rows.findIndex((row) => row === place.cursor.shown[place.cursor.index]);
  const { hits } = searchRows(rows, folds, query);
  search.setQuery(query);
  go(finder, (hits.find((hit) => hit.at >= here) ?? hits[0])?.id);
}

/** The hit after or before the current one, round. */
function step(finder: Finder, by: 1 | -1): void {
  const { hits } = finder.search.found;
  const was = hits.findIndex((hit) => hit.id === finder.search.hit);
  go(finder, hits[was < 0 ? 0 : (was + by + hits.length) % hits.length]?.id);
}

/** Closes the search. The folds it held open close again: the cursor goes to the one that hides its row. */
function closeSearch({ rows, folds, search, place }: Finder): void {
  const here = place.cursor.shown[place.cursor.index];
  search.setQuery(null);
  if (!here) return;
  const still = new Set(visibleRows(rows, folds, new Set()).map((row) => row.id));
  const holder = still.has(here.id) ? undefined : here.under.findLast((id) => still.has(id));
  if (holder !== undefined) place.jump(holder);
}

function countText({ query, found, hit }: Search): string {
  if (!query) return '';
  if (!found.hits.length) return 'No results';
  return `${found.hits.findIndex((one) => one.id === hit) + 1} of ${found.hits.length} · enter for the next`;
}

function FindLine({ finder, query: written, focused }: Readonly<{ finder: Finder; query: string; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const { search } = finder;
  useKeys(focused, [
    { key: 'return', label: 'next', run: () => step(finder, 1) },
    { key: 'down', run: () => step(finder, 1) },
    { key: 'up', label: 'previous', run: () => step(finder, -1) },
    { key: 'escape', label: 'close', run: () => closeSearch(finder) },
  ]);
  useHoldsEscape(focused);
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      <text fg={theme.muted} flexShrink={0}>
        {'Search '}
      </text>
      <TextField value={written} onChange={(query) => write(finder, query)} focused={focused} />
      <text fg={theme.muted} flexShrink={0}>{` ${countText(search)} `}</text>
    </box>
  );
}

interface LogKeys {
  readonly place: Place;
  readonly folding: Folding;
  readonly search: Search;
  readonly rows: readonly LogRow[];
  readonly going: boolean;
  readonly toggleTimes: () => void;
  readonly pan: (by: number) => void;
}

function foldKeys({ place, folding }: LogKeys): KeyBinding[] {
  const { cursor } = place;
  return [
    { key: 'space', label: 'fold', run: () => cursor.click(cursor.index, true) },
    { key: 'e', label: 'unfold all', run: () => folding.all(true) },
    { key: 'c', label: 'fold all', run: () => folding.all(false) },
  ];
}

function keysOf(view: LogKeys): KeyBinding[] {
  const { search, rows } = view;
  const open = (): void => search.setQuery('');
  return [
    { key: '/', label: 'search', run: open },
    { key: 'ctrl+f', run: open },
    { key: 'left', label: 'sideways', run: () => view.pan(-8) },
    { key: 'right', label: 'sideways', run: () => view.pan(8) },
    ...(rows.some((row) => row.fold) ? foldKeys(view) : []),
    ...(rows.some((row) => row.time) ? [{ key: 't', label: 'timestamps', run: view.toggleTimes }] : []),
    ...(view.going ? [{ key: 'f', label: 'follow', run: view.place.toggleFollow }] : []),
  ];
}

interface LogViewProps {
  readonly rows: readonly LogRow[];
  readonly folding: Folding;
  readonly focused: boolean;
  /** More lines may come: the end stays in view until the cursor is moved up. */
  readonly going?: boolean | undefined;
  readonly empty: string;
}

export function LogView({ rows, folding, focused, going = false, empty }: LogViewProps): ReactNode {
  const search = useSearch(rows, folding.folds);
  const shown = useMemo(() => visibleRows(rows, folding.folds, search.found.holding), [rows, folding.folds, search.found.holding]);
  const finding = search.query !== null;
  const place = usePlace({ shown, focused: focused && !finding, going, turnFold: folding.turn });
  const [timestamps, toggleTimes] = useTimestamps();
  const [left, setLeft] = useState(0);
  const [width, setWidth] = useState(200);
  useKeys(focused && !finding, keysOf({ place, folding, search, rows, going, toggleTimes, pan: (by) => setLeft((was) => Math.max(0, was + by)) }));
  const look: Look = {
    focused,
    timestamps,
    left,
    width,
    needle: (search.query ?? '').toLowerCase(),
    digits: String(rows.length).length,
    isOpen: (id, fold) => search.found.holding.has(id) || isOpen(folding.folds, id, fold),
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {search.query === null ? null : <FindLine finder={{ rows, folds: folding.folds, search, place }} query={search.query} focused={focused} />}
      {place.following ? <Message text="Following the end" /> : null}
      <LogLines cursor={place.cursor} look={look} empty={empty} onWidth={setWidth} />
    </box>
  );
}

/** The whole log of a job of GitHub Actions. */
export function ActionsLog({ text, focused }: Readonly<{ text: string; focused: boolean }>): ReactNode {
  const folding = useFolds();
  const rows = useMemo(() => actionsRows(text, { prefix: 'w', under: [] }), [text]);
  return <LogView rows={rows} folding={folding} focused={focused} empty="No output yet" />;
}

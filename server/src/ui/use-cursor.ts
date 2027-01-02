// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cursor of a list or a table: what is selected, what shows, the filter and the keys. The selection is kept by the
// item's key, so it stays on its item when the list is read again.
import { useEffect, useRef, useState } from 'react';
import type { KeyBinding } from './contract';
import { filterItems, scrollTo, within } from './cursor';
import { useHoldsEscape, useKeys, useShell, useTyping } from './hooks';
import { yesClock } from './prepared';

export interface CursorOptions<T> {
  readonly items: readonly T[];
  readonly keyOf: (item: T) => string;
  /** What the filter reads of an item. */
  readonly textOf: (item: T) => string;
  /** What a filter being written leaves, where it is not the matching items alone, as the side bar's tree. */
  readonly narrow?: ((query: string) => readonly T[]) | undefined;
  readonly focused: boolean;
  /** The selected key, for a view that decides it itself; without it the list does. */
  readonly selected?: string | null | undefined;
  /** The cursor is on another item. Also said for the first one. */
  readonly onSelect?: ((item: T) => void) | undefined;
  /** Enter, or a click on the selected item. */
  readonly onOpen?: ((item: T) => void) | undefined;
  /** What the keys say Enter does, where it is not to open. */
  readonly openLabel?: string | undefined;
  readonly filterable?: boolean | undefined;
  /** A row the cursor passes over, as a heading. */
  readonly skips?: ((item: T) => boolean) | undefined;
  /** For rows that are put in order anew: until the user moves the cursor, it is on the top row, whatever that is. */
  readonly unmovedAtTop?: boolean | undefined;
  /** The user moved the cursor, with a key or the mouse. */
  readonly onMove?: (() => void) | undefined;
  /**
   * For rows that do things and come and go by themselves, as commands: rows of one kind stand in for each other. When
   * the row under the cursor goes, it goes to the nearest one of its kind, or to none, and Enter waits a moment after
   * such a change. Without it the cursor keeps its place.
   */
  readonly kindOf?: ((item: T) => string) | undefined;
  /** What a row of those acts on, where its key does not say it: Enter waits a moment when it changes under the cursor. */
  readonly meansOf?: ((item: T) => string) | undefined;
  /** What the rows are of, as a tab: they are other rows then, and the cursor keeps its place in them. */
  readonly of?: string | undefined;
}

export interface Cursor<T> {
  /** The items the filter leaves. */
  readonly shown: readonly T[];
  /** -1 while it is on no row. */
  readonly index: number;
  readonly top: number;
  readonly height: number;
  readonly setHeight: (rows: number) => void;
  readonly to: (index: number) => void;
  readonly move: (by: number) => void;
  /** Selects the item at `index`, and opens it when it was selected already or `open` says so. */
  readonly click: (index: number, open?: boolean) => void;
  readonly filter: string;
  readonly setFilter: (query: string) => void;
  /** The filter is being written. */
  readonly filtering: boolean;
  /** Leaves the writing of the filter, which stays: the user went to the rows. */
  readonly keep: () => void;
}

/** The item the cursor holds: it stays on it when the list is read anew, though the item changes place. */
interface Held {
  /** Its place, also kept while the cursor is on no row. */
  readonly index: number;
  readonly key: string | null;
  readonly kind?: string | undefined;
}

/** Where the cursor is: `index` is -1 for no row. */
interface Found {
  readonly index: number;
  readonly held: Held;
}

const nothing = (): boolean => false;

const TOP: Held = { index: 0, key: null };

/** How long Enter does nothing once another row came under the cursor by itself. */
const MOMENT_MS = 1000;

/** Whether there is a row at `index` that the cursor may be on. */
function isFree<T>(shown: readonly T[], index: number, skips: (item: T) => boolean): boolean {
  const item = shown[index];
  return item !== undefined && !skips(item);
}

/** The row at `at`, or the next one the cursor may be on going `step`, else the nearest the other way; -1 for none. */
function landing<T>(shown: readonly T[], at: number, step: number, skips: (item: T) => boolean): number {
  for (const way of [step, -step]) {
    for (let index = at; index >= 0 && index < shown.length; index += way) if (isFree(shown, index, skips)) return index;
  }
  return -1;
}

/** The row nearest to `from` that `fits`, the one after it before the one over it; -1 for none. */
function nearest(count: number, from: number, fits: (index: number) => boolean): number {
  for (let step = 0; step < count; step += 1) {
    const found = [from + step, from - step].find(fits);
    if (found !== undefined) return found;
  }
  return -1;
}

type Rules<T> = Pick<CursorOptions<T>, 'keyOf' | 'selected' | 'kindOf'> & { readonly skips: (item: T) => boolean };

/** Where to look from: the selected key, else the held one, else the place; with kinds, the nearest row of its kind. */
function startOf<T>(shown: readonly T[], { keyOf, selected, kindOf, skips }: Rules<T>, held: Held): number {
  const at = (key: string | null | undefined): number => (key === null || key === undefined ? -1 : shown.findIndex((item) => keyOf(item) === key));
  const found = [at(selected), at(held.key)].find((index) => index >= 0);
  if (found !== undefined) return found;
  const place = within(held.index, shown.length);
  if (!kindOf || held.kind === undefined) return place;
  return nearest(shown.length, place, (index) => {
    const item = shown[index];
    return item !== undefined && !skips(item) && kindOf(item) === held.kind;
  });
}

/** On no row it keeps what it wanted and its place: nothing of its kind is there, or nothing it may be on. */
function findCursor<T>(shown: readonly T[], rules: Rules<T>, held: Held): Found {
  const from = startOf(shown, rules, held);
  const index = from < 0 ? -1 : landing(shown, from, 1, rules.skips);
  const item = shown[index];
  if (item === undefined) return { index: -1, held: { ...held, index: within(held.index, shown.length) } };
  return { index, held: { index, key: rules.keyOf(item), kind: rules.kindOf?.(item) } };
}

/**
 * The rows to show with the one at `index`: those just over it that the cursor cannot come to, as its heading, and at
 * the end of the list those under it. In the order to bring them in, `index` last, which shows whatever the room.
 */
function edgesOf<T>(shown: readonly T[], index: number, skips: (item: T) => boolean): readonly number[] {
  const passed = (at: number): boolean => at >= 0 && at < shown.length && !isFree(shown, at, skips);
  let first = index;
  while (passed(first - 1)) first -= 1;
  let last = index;
  while (passed(last + 1)) last += 1;
  return [last === shown.length - 1 ? last : index, first, index];
}

function useScroll(rows: readonly number[], height: number, count: number): number {
  const top = useRef(0);
  for (const row of rows) top.current = scrollTo(top.current, row, { height, count });
  return top.current;
}

/** Says each item the cursor comes to, once: not again when the list is read anew. */
function useSelection<T>(item: T | undefined, itemKey: string | null, onSelect: ((item: T) => void) | undefined): (moved: T, key: string) => void {
  const select = useRef(onSelect);
  select.current = onSelect;
  const already = useRef<string | null>(null);
  useEffect(() => {
    if (item !== undefined && already.current !== itemKey) select.current?.(item);
    already.current = null;
  }, [itemKey]); // eslint-disable-line react-hooks/exhaustive-deps -- the item is read through its key
  return (moved, key) => {
    already.current = key;
    select.current?.(moved);
  };
}

interface Under {
  readonly key: string | null;
  readonly means: string;
  /** What the list is asked for: what comes with a change of it did not come by itself. */
  readonly asked: string;
}

/** Whether another row, or another meaning, came under the cursor a moment ago with nobody having asked for it. */
function useSlid(now: Under): { readonly early: () => boolean; readonly moved: (key: string, means: string) => void } {
  const seen = useRef<Under | null>(null);
  const slid = useRef(Number.NEGATIVE_INFINITY);
  const was = seen.current;
  const same = was !== null && was.asked === now.asked;
  if (same && (was.key !== now.key || was.means !== now.means)) slid.current = yesClock.now();
  // Other rows have nothing to slide from until the first of them is there.
  seen.current = same || now.key !== null ? now : null;
  return {
    early: () => yesClock.now() - slid.current < MOMENT_MS,
    moved: (key, means) => {
      seen.current = { key, means, asked: now.asked };
      slid.current = Number.NEGATIVE_INFINITY;
    },
  };
}

/** The place of the cursor at this draw, and how a move is kept. */
function useHeld<T>(shown: readonly T[], options: CursorOptions<T>, skips: (item: T) => boolean) {
  const { keyOf, selected, kindOf, of } = options;
  const held = useRef<Held>(TOP);
  // A move is kept in the ref above: the state only draws the list again.
  const [, setMoved] = useState<Held>(TOP);
  const byUser = useRef(false);
  const rows = useRef(of);
  // Other rows, as another tab's: the kind of row it was on says nothing of them.
  if (rows.current !== of) held.current = { index: held.current.index, key: held.current.key };
  rows.current = of;
  const found = findCursor(shown, { keyOf, selected, kindOf, skips }, options.unmovedAtTop && !byUser.current ? TOP : held.current);
  held.current = found.held;
  const put = (next: Held): void => {
    held.current = next;
    setMoved(next);
  };
  return { index: found.index, place: found.held.index, put, byUser };
}

/** The row the cursor is on, how the user moves to another, and what Enter does on it. */
function useRow<T>(shown: readonly T[], options: CursorOptions<T>, filter: string) {
  const { keyOf, onOpen, kindOf, meansOf = () => '', skips = nothing } = options;
  const { index, place, put, byUser } = useHeld(shown, options, skips);
  const item = shown[index];
  const itemKey = item === undefined ? null : keyOf(item);
  const said = useSelection(item, itemKey, options.onSelect);
  const slid = useSlid({ key: itemKey, means: item === undefined ? '' : meansOf(item), asked: [options.selected, filter, options.of].join('\n') });
  const to = (next: number, step = next < index ? -1 : 1): void => {
    const at = landing(shown, within(next, shown.length), step, skips);
    const found = shown[at];
    if (found === undefined) return;
    byUser.current = true;
    options.onMove?.();
    put({ index: at, key: keyOf(found), kind: kindOf?.(found) });
    slid.moved(keyOf(found), meansOf(found));
    // A view that keeps the selection itself hears the move, and answers with `selected`.
    if (options.selected !== undefined && keyOf(found) !== itemKey) said(found, keyOf(found));
  };
  // On no row it goes on from the place it had; with no row to be on, the list still scrolls.
  const fromNone = (by: number): void => {
    if (shown.some((one) => !skips(one))) to(by < 0 ? place - 1 : place, Math.sign(by));
    else put({ index: within(place + by, shown.length), key: null });
  };
  const move = (by: number): void => {
    if (index >= 0) to(index + by);
    else if (by !== 0) fromNone(by);
  };
  const waits = (): boolean => kindOf !== undefined && slid.early();
  const open =
    onOpen && item !== undefined
      ? () => {
          if (!waits()) onOpen(item);
        }
      : null;
  return { index, place, to, move, open };
}

interface Field {
  readonly toFilter: (on: boolean) => void;
  /** Leaves the writing of the filter, which stays. */
  readonly keep: () => void;
}

/**
 * Enter opens; while the filter is written it also leaves the writing, so that the keys act on the row again. With no
 * row it stays in the writing: the keys would act on one that does not show.
 */
function enterKeys(cursor: Cursor<unknown>, { open, field, label = 'open' }: Opening): KeyBinding[] {
  const keep = cursor.filtering && cursor.index >= 0 ? field?.keep : undefined;
  if (!keep) return open ? [{ key: 'return', label, run: open }] : [];
  const run = (): void => {
    keep();
    open?.();
  };
  return [{ key: 'return', label: open ? label : 'keep', run }];
}

function filterKeys({ filtering, filter }: Cursor<unknown>, { toFilter }: Field): KeyBinding[] {
  const keys: KeyBinding[] = [];
  if (!filtering) keys.push({ key: '/', label: 'filter', run: () => toFilter(true) });
  if (filtering || filter) keys.push({ key: 'escape', label: 'clear', run: () => toFilter(false) });
  return keys;
}

interface Opening {
  readonly open: (() => void) | null;
  readonly field: Field | null;
  readonly label?: string | undefined;
}

function bindingsOf(cursor: Cursor<unknown>, opening: Opening): KeyBinding[] {
  const { field } = opening;
  const page = Math.max(1, cursor.height - 1);
  const keys: KeyBinding[] = [
    { key: 'up', label: 'move', run: () => cursor.move(-1) },
    { key: 'down', label: 'move', run: () => cursor.move(1) },
    { key: 'pageup', run: () => cursor.move(-page) },
    { key: 'pagedown', run: () => cursor.move(page) },
    { key: 'k', run: () => cursor.move(-1) },
    { key: 'j', run: () => cursor.move(1) },
    { key: 'home', run: () => cursor.to(0) },
    { key: 'end', run: () => cursor.to(cursor.shown.length - 1) },
    { key: 'g', run: () => cursor.to(0) },
    { key: 'shift+g', run: () => cursor.to(cursor.shown.length - 1) },
  ];
  keys.push(...enterKeys(cursor, opening));
  return field ? [...keys, ...filterKeys(cursor, field)] : keys;
}

/** While the filter is written the letters are its text; while it holds anything, Escape is its own. */
function useFilterClaims({ focused, filtering, filter }: { focused: boolean; filtering: boolean; filter: string }): void {
  const { keysFree } = useShell();
  useTyping(filtering && focused && keysFree);
  useHoldsEscape(focused && (filtering || filter !== ''));
}

/** The filter over the items: what it leaves, its text, and whether it is being written. */
function useFilter<T>({ items, textOf, narrow }: Pick<CursorOptions<T>, 'items' | 'textOf' | 'narrow'>) {
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const toFilter = (on: boolean): void => {
    setFiltering(on);
    if (!on) setFilter('');
  };
  const shown = narrow && filter.trim() ? narrow(filter) : filterItems(items, filter, textOf);
  return { shown, filter, setFilter, filtering, toFilter, keep: () => setFiltering(false) };
}

export function useCursor<T>(options: CursorOptions<T>): Cursor<T> {
  const { focused, onOpen, filterable, skips = nothing } = options;
  const field = useFilter(options);
  const { shown, filter, setFilter, filtering } = field;
  const [height, setHeight] = useState(100);
  const { index, place, to, move, open } = useRow(shown, options, filter);
  const top = useScroll(edgesOf(shown, place, skips), height, shown.length);
  useFilterClaims({ focused, filtering, filter });
  const cursor: Cursor<T> = {
    shown,
    index,
    top,
    height,
    setHeight,
    to,
    move,
    click: (at, opens) => {
      const found = shown[at];
      // A heading takes no cursor, and opens nothing.
      if (found === undefined || skips(found)) return;
      field.keep();
      to(at);
      if (opens || at === index) onOpen?.(found);
    },
    filter,
    setFilter,
    filtering,
    keep: field.keep,
  };
  useKeys(focused, bindingsOf(cursor, { open, field: filterable ? field : null, label: options.openLabel }));
  return cursor;
}

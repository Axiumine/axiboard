// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cursor of a list or a table: what is selected, what shows, the filter and the keys. The selection is kept by the
// item's key, so it stays on its item when the list is read again.
import { useEffect, useRef, useState } from 'react';
import type { KeyBinding } from './contract';
import { filterItems, scrollTo, within } from './cursor';
import { useHoldsEscape, useKeys, useShell, useTyping } from './hooks';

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
  readonly filterable?: boolean | undefined;
  /** A row the cursor passes over, as a heading. */
  readonly skips?: ((item: T) => boolean) | undefined;
  /** For rows that are put in order anew: until the user moves the cursor, it is on the top row, whatever that is. */
  readonly unmovedAtTop?: boolean | undefined;
  /** The user moved the cursor, with a key or the mouse. */
  readonly onMove?: (() => void) | undefined;
}

export interface Cursor<T> {
  /** The items the filter leaves. */
  readonly shown: readonly T[];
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
}

/** The item the cursor holds: it stays on it when the list is read anew, though the item changes place. */
interface Held {
  readonly index: number;
  readonly key: string | null;
}

const nothing = (): boolean => false;

const TOP: Held = { index: 0, key: null };

/** The row at `at`, or the next one the cursor may be on going `step`, else the nearest the other way. */
function landing<T>(shown: readonly T[], at: number, step: number, skips: (item: T) => boolean): number {
  const free = (index: number): boolean => {
    const item = shown[index];
    return item !== undefined && !skips(item);
  };
  for (const way of [step, -step]) {
    for (let index = at; index >= 0 && index < shown.length; index += way) if (free(index)) return index;
  }
  return at;
}

/** Where the cursor is: on the selected key, else on the item it held, else where it was. */
function findCursor<T>(shown: readonly T[], keyOf: (item: T) => string, { selected, held, skips }: { selected: string | null | undefined; held: Held; skips: (item: T) => boolean }): Held {
  const at = (key: string | null | undefined): number => (key === null || key === undefined ? -1 : shown.findIndex((item) => keyOf(item) === key));
  const found = [at(selected), at(held.key)].find((index) => index >= 0);
  const index = landing(shown, found ?? within(held.index, shown.length), 1, skips);
  const item = shown[index];
  return { index, key: item === undefined ? held.key : keyOf(item) };
}

function useScroll(index: number, height: number, count: number): number {
  const top = useRef(0);
  top.current = scrollTo(top.current, index, { height, count });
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

function bindingsOf(cursor: Cursor<unknown>, { open, filter }: { open: (() => void) | null; filter: ((on: boolean) => void) | null }): KeyBinding[] {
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
  if (open) keys.push({ key: 'return', label: 'open', run: open });
  if (filter && !cursor.filtering) keys.push({ key: '/', label: 'filter', run: () => filter(true) });
  if (filter && (cursor.filtering || cursor.filter)) keys.push({ key: 'escape', label: 'clear', run: () => filter(false) });
  return keys;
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
  return { shown, filter, setFilter, filtering, toFilter };
}

export function useCursor<T>(options: CursorOptions<T>): Cursor<T> {
  const { keyOf, focused, onSelect, onOpen, filterable, skips = nothing } = options;
  const held = useRef<Held>({ index: 0, key: null });
  // A move is kept in the ref above: the state only draws the list again.
  const [, setMoved] = useState<Held>(held.current);
  const { shown, filter, setFilter, filtering, toFilter } = useFilter(options);
  const [height, setHeight] = useState(100);
  const byUser = useRef(false);
  held.current = findCursor(shown, keyOf, { selected: options.selected, held: options.unmovedAtTop && !byUser.current ? TOP : held.current, skips });
  const { index } = held.current;
  const top = useScroll(index, height, shown.length);
  const item = shown[index];
  const itemKey = item === undefined ? null : keyOf(item);
  const said = useSelection(item, itemKey, onSelect);
  useFilterClaims({ focused, filtering, filter });
  const to = (next: number): void => {
    const at = landing(shown, within(next, shown.length), next < index ? -1 : 1, skips);
    const found = shown[at];
    if (found === undefined) return;
    byUser.current = true;
    options.onMove?.();
    held.current = { index: at, key: keyOf(found) };
    setMoved(held.current);
    // A view that keeps the selection itself hears the move, and answers with `selected`.
    if (options.selected !== undefined && keyOf(found) !== itemKey) said(found, keyOf(found));
  };
  const cursor: Cursor<T> = {
    shown,
    index,
    top,
    height,
    setHeight,
    to,
    move: (by) => to(index + by),
    click: (at, open) => {
      const found = shown[at];
      // A heading takes no cursor, and opens nothing.
      if (found === undefined || skips(found)) return;
      to(at);
      if (open || at === index) onOpen?.(found);
    },
    filter,
    setFilter,
    filtering,
  };
  const open = onOpen && item !== undefined ? () => onOpen(item) : null;
  useKeys(focused, bindingsOf(cursor, { open, filter: filterable ? toFilter : null }));
  return cursor;
}

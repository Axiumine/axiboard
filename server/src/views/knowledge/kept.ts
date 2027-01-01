// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge views keep while the program runs, so that reading a symbol and coming back loses neither
// what was asked nor what was answered; and what another view asks them to show, taken once.
import type { Link } from '../../link/link';
import type { ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { useFollowOnce } from '../../ui/use-follow-once';

/** One kept value. It is written also after its view is gone, as by an answer that comes late. */
export interface Cell<T> {
  readonly get: () => T | undefined;
  readonly set: (value: T | undefined) => void;
}

/** Makes the hook that gives one kind of kept value, by engine and key. */
export function createCells<T>(): (key: string) => Cell<T> {
  const all = new WeakMap<Link, Map<string, T | undefined>>();
  return function useCell(key) {
    const { link } = useShell();
    const mine = all.get(link) ?? new Map<string, T | undefined>();
    all.set(link, mine);
    const set = (value: T | undefined): void => {
      mine.set(key, value);
    };
    return { get: () => mine.get(key), set };
  };
}

/** Takes what a view was opened to show on this tab, once. */
export function useRequest(focusOn: ViewTarget['focusOn'], tab: string, take: (asked: Readonly<Record<string, string>>) => void): void {
  useFollowOnce(focusOn, focusOn?.['tab'] === tab ? focusOn : undefined, take);
}

/** What a view last read: one drawn anew shows it while it reads again. */
export function keptData<T>(cell: Cell<T>, data: T | undefined): T | undefined {
  if (data !== undefined) cell.set(data);
  return data ?? cell.get();
}

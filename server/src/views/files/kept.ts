// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view was showing, kept while the program runs: a view is drawn anew each time the user comes back to it, and
// going into a file and back must not close the folders or lose the search.
import { useState } from 'react';
import type { Link } from '../../link/link';
import { useShell } from '../../ui/hooks';

/** Keeps one kind of value, by engine and key: `useState` that starts where it was left. */
export function createKept<T>(): (key: string, first: () => T) => [T, (next: (was: T) => T) => void] {
  const all = new WeakMap<Link, Map<string, T>>();
  return function useKept(key, first) {
    const { link } = useShell();
    const mine = all.get(link) ?? new Map<string, T>();
    all.set(link, mine);
    const [value, setValue] = useState<T>(() => mine.get(key) ?? first());
    const set = (next: (was: T) => T): void =>
      setValue((was) => {
        const made = next(was);
        mine.set(key, made);
        return made;
      });
    return [value, set];
  };
}

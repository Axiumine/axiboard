// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { create } from 'zustand';

import { PLAIN_SEARCH, textSearchOf, type TextSearch } from '@axiboard/shared/list-search';
import { NONE, type Excluded } from './useSessionSearch';

// The sidebar's list and the cards beside it are one view of the same sessions:
// what is searched, with which buttons, what was left out of the search and each Re-sort hold for both.

type Entry = { query: string; options: TextSearch; left: Excluded; turn: number };
// "Search titles only" is not among them: each list keeps it in its own way.
const EMPTY: Entry = { query: '', options: textSearchOf(PLAIN_SEARCH), left: NONE, turn: 0 };

const useStore = create<{ byScope: Record<string, Entry> }>(() => ({ byScope: {} }));

/** One value of a scope's shared state (`all`, or a project's id), as useState would give it. */
export function useShared<K extends keyof Entry>(scope: string, key: K): [Entry[K], Dispatch<SetStateAction<Entry[K]>>] {
  const value = useStore((s) => (s.byScope[scope] ?? EMPTY)[key]);
  const set = useCallback(
    (next: SetStateAction<Entry[K]>) =>
      useStore.setState(({ byScope }) => {
        const entry = byScope[scope] ?? EMPTY;
        const made = typeof next === 'function' ? (next as (before: Entry[K]) => Entry[K])(entry[key]) : next;
        return { byScope: { ...byScope, [scope]: { ...entry, [key]: made } } };
      }),
    [scope, key],
  );
  return [value, set];
}

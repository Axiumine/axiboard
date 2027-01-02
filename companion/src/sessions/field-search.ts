// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search under the one list's field. Its "Search titles only" is "Search in messages" turned round, and it holds for
// every view of that list; which messages to search stays a choice of the sessions.
import { useCallback, useMemo } from 'react';

import { useOneList } from '@/projects/one-list';
import { useViewPrefs, type SearchPrefs, type ViewScope } from './list-prefs';

/** What the field searches: all the messages, unless the first or the last ones were asked for. */
export function fieldSearch(saved: SearchPrefs, titlesOnly: boolean): SearchPrefs {
  return { inMessages: !titlesOnly, which: saved.inMessages ? saved.which : 'all', n: saved.n };
}

/** The search of a list, and how to change it. `underField`: the list stands under the one list's field. */
export function useSearchPrefs(scope: ViewScope, underField: boolean): [SearchPrefs, (patch: Partial<SearchPrefs>) => void] {
  const saved = useViewPrefs((s) => s[scope].search);
  const change = useViewPrefs((s) => s.change);
  const titlesOnly = useOneList((s) => s.titlesOnly);
  const choose = useOneList((s) => s.choose);
  const search = useMemo(() => (underField ? fieldSearch(saved, titlesOnly) : saved), [underField, saved, titlesOnly]);
  const changeSearch = useCallback(
    (patch: Partial<SearchPrefs>) => {
      const { inMessages, ...window } = patch;
      if (!underField) change(scope, { search: patch });
      else if (inMessages === undefined) change(scope, { search: { ...window, inMessages: true } });
      else choose({ titlesOnly: !inMessages });
    },
    [underField, change, scope, choose],
  );
  return [search, changeSearch];
}

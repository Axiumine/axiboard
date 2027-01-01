// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Find in Folder…" of the tree: the search starts with that folder in "Include", once for each time it is asked.
import { useEffect, useRef } from 'react';
import type { SearchForm } from '@axiboard/shared/file-search';
import type { ViewTarget } from '../../ui/contract';

interface Panel {
  readonly fields: readonly string[];
  readonly showGlobs: () => void;
  readonly go: (at: 'query') => void;
  readonly search: { readonly set: (change: Partial<SearchForm>) => void };
}

/** The targets that were taken already: coming back to the search keeps what was written since. */
const taken = new WeakSet<ViewTarget>();

export function useFindInFolder(target: ViewTarget, panel: Panel): void {
  const latest = useRef(panel);
  latest.current = panel;
  useEffect(() => {
    const { fields, showGlobs, go, search } = latest.current;
    const within = target.focusOn?.['within'];
    if (within === undefined || taken.has(target)) return;
    taken.add(target);
    search.set({ include: within });
    // The field shows what is searched in.
    if (!fields.includes('include')) showGlobs();
    go('query');
  }, [target]);
}

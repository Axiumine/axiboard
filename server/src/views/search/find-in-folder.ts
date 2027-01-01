// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Find in Folder…" of the tree: the search starts with that folder in "Include", once for each time it is asked.
import type { SearchForm } from '@axiboard/shared/file-search';
import type { ViewTarget } from '../../ui/contract';
import { useOrder } from '../../ui/orders';

interface Panel {
  readonly fields: readonly string[];
  readonly showGlobs: () => void;
  readonly go: (at: 'query') => void;
  readonly search: { readonly set: (change: Partial<SearchForm>) => void };
}

export function useFindInFolder({ focusOn }: ViewTarget, panel: Panel): void {
  useOrder(focusOn, 'within', true, (within) => {
    const { fields, showGlobs, go, search } = panel;
    search.set({ include: within });
    // The field shows what is searched in.
    if (!fields.includes('include')) showGlobs();
    go('query');
  });
}

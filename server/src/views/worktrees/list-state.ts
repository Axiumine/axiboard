// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the Worktrees view is: the row, the filter, the ticks, the panel open over the list and the line that says
// what happened.
import type { WorktreeFilter } from '@axiboard/shared/worktree-list';
import { useState } from 'react';
import type { Status } from './ops';

export type Panel = { readonly kind: 'list' } | { readonly kind: 'create' | 'merged'; readonly repo: string } | { readonly kind: 'remove' | 'changes'; readonly path: string } | { readonly kind: 'settings' };

export interface ListState {
  readonly selected: string | null;
  readonly filter: WorktreeFilter;
  readonly ticked: ReadonlySet<string>;
  readonly panel: Panel;
  readonly status: Status | null;
}

export interface ListStore extends ListState {
  readonly set: (change: Partial<ListState>) => void;
  readonly tick: (path: string) => void;
  readonly close: () => void;
}

export function useListState(): ListStore {
  const [state, setState] = useState<ListState>({ selected: null, filter: 'all', ticked: new Set(), panel: { kind: 'list' }, status: null });
  const set = (change: Partial<ListState>): void => setState((was) => ({ ...was, ...change }));
  return {
    ...state,
    set,
    tick: (path) =>
      setState((was) => {
        const ticked = new Set(was.ticked);
        if (!ticked.delete(path)) ticked.add(path);
        return { ...was, ticked };
      }),
    close: () => set({ panel: { kind: 'list' } }),
  };
}

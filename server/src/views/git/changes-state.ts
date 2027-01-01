// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the Changes view is: the row the cursor is on, which side has the keyboard, what the right side shows.
import type { Change } from '@axiboard/shared/remote/dto-git';
import { useState } from 'react';
import type { ChangeRow } from './changes-rows';

/** What the right side shows of the file under the cursor, or instead of it. */
export type Panel = { readonly kind: 'diff' } | { readonly kind: 'lines' } | { readonly kind: 'commit'; readonly folder: string } | { readonly kind: 'edit'; readonly row: ChangeRow; readonly line?: number | undefined };

export interface ChangesState {
  readonly tree: boolean;
  readonly collapsed: ReadonlySet<string>;
  readonly side: 'left' | 'right';
  readonly panel: Panel;
  readonly selected: string | null;
}

export interface ChangesStore extends ChangesState {
  readonly set: (change: Partial<ChangesState>) => void;
  readonly fold: (key: string) => void;
  /** Back to the list, with the diff beside it. */
  readonly back: () => void;
}

export function useChangesState(): ChangesStore {
  const [state, setState] = useState<ChangesState>({ tree: false, collapsed: new Set(), side: 'left', panel: { kind: 'diff' }, selected: null });
  const set = (change: Partial<ChangesState>): void => setState((was) => ({ ...was, ...change }));
  return {
    ...state,
    set,
    fold: (key) =>
      setState((was) => {
        const collapsed = new Set(was.collapsed);
        if (!collapsed.delete(key)) collapsed.add(key);
        return { ...was, collapsed };
      }),
    back: () => set({ side: 'left', panel: { kind: 'diff' } }),
  };
}

/** The file under the cursor and the side of it a diff shows: none for a conflict, which shows as git shows it. */
export function fileUnder(row: ChangeRow | undefined): { folder: string; change: Change; side: 'staged' | 'unstaged' | null; row: ChangeRow } | null {
  if (row?.kind !== 'file') return null;
  return { folder: row.repo.path, change: row.change, side: row.section.side, row };
}

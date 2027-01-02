// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the Changes view is: the row the cursor is on, which side has the keyboard, what the right side shows.
import type { Change } from '@axiboard/shared/remote/dto-git';
import { useState } from 'react';
import type { ChangeRow } from './changes-rows';
import type { OpenAt } from './comment-state';

/** What the right side shows of the file under the cursor, or instead of it. */
export type Panel =
  | { readonly kind: 'diff' }
  | { readonly kind: 'lines' }
  /** The diff of the row `key` with the comments on its lines. */
  | { readonly kind: 'comment'; readonly key: string; readonly open?: OpenAt | undefined }
  | { readonly kind: 'commit'; readonly folder: string }
  | { readonly kind: 'edit'; readonly row: ChangeRow; readonly line?: number | undefined };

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

/** The right side once the cursor is on the row `key`: the diff again, but where what is written is of no row or of it. */
export function panelAt(panel: Panel, key: string): { readonly panel?: Panel } {
  const stays = panel.kind === 'commit' || panel.kind === 'edit' || (panel.kind === 'comment' && panel.key === key);
  return stays ? {} : { panel: { kind: 'diff' } };
}

/** The file under the cursor and the side of it a diff shows: none for a conflict, which shows as git shows it. */
export function fileUnder(row: ChangeRow | undefined): { folder: string; change: Change; side: 'staged' | 'unstaged' | null; row: ChangeRow } | null {
  if (row?.kind !== 'file') return null;
  return { folder: row.repo.path, change: row.change, side: row.section.side, row };
}

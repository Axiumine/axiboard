// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One column or side by side: by the width of the diff, until the user turns it. The choice holds for every diff while
// the program runs.
import { useEffect } from 'react';
import { createStore, useStore } from './store';

export type DiffLayout = 'unified' | 'split';

/** From this many columns on there is room for the two sides. */
export const SIDE_BY_SIDE_COLUMNS = 140;

const layout = createStore<{ chosen: DiffLayout | null; shown: DiffLayout }>({ chosen: null, shown: 'unified' });

/** The other layout than the one on screen. For the keys of a list beside a diff: the diff takes `v` by itself. */
export function turnDiffLayout(): void {
  layout.set(({ shown }) => {
    const next = shown === 'split' ? 'unified' : 'split';
    return { chosen: next, shown: next };
  });
}

/** The layout of a diff this many columns wide. */
export function useDiffLayout(width: number): DiffLayout {
  const { chosen } = useStore(layout);
  const shown = chosen ?? (width >= SIDE_BY_SIDE_COLUMNS ? 'split' : 'unified');
  useEffect(() => {
    layout.set((was) => (was.shown === shown ? was : { ...was, shown }));
  }, [shown]);
  return shown;
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which groups of sessions split in one page (split-groups.ts) are folded in the sidebar's drawers, by the id of
// their layout. Kept as long as the window is: a reload finds them as they were, a restart has them all open.

import { isList } from '../../../common/unknown-values';

const KEY = 'projects.splitsFolded';

function read(): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return isList(saved) ? saved.map(String) : [];
  } catch {
    return [];
  }
}

export const splitFolded = (id: string): boolean => read().includes(id);

export function foldSplit(id: string, folded: boolean): void {
  const others = read().filter((other) => other !== id);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(folded ? [...others, id] : others));
  } catch {
    /* storage may be unavailable */
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Shift and an arrow move a row among those that are kept in an order: pinned sessions, starred projects.
import type { KeyBinding } from '../../ui/contract';

/** A key for each way the row can go: `moved` answers the ids in their new order, or null where it cannot go. */
export const moveKeys = (moved: (step: 1 | -1) => string[] | null, save: (ids: string[]) => unknown): KeyBinding[] =>
  ([-1, 1] as const).flatMap((step): KeyBinding[] => {
    const ids = moved(step);
    return ids ? [{ key: step < 0 ? 'shift+up' : 'shift+down', label: 'move', run: () => void save(ids) }] : [];
  });

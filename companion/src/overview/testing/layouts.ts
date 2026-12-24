// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Placed } from '@axiboard/shared/overview/types';
import type { OverviewLayoutDto } from '@axiboard/shared/remote/dto-overview';
import { computer } from './fake-connection';

// The Overviews a computer keeps, for the tests of the one that is composed.

export const ITEMS: readonly Placed[] = [
  { id: 'next-step', x: 0, y: 0, w: 6, h: 4 },
  // One of a newer version.
  { id: 'from-the-future', x: 6, y: 0, w: 6, h: 4 },
  { id: 'phases', x: 0, y: 4, w: 6, h: 4 },
];

const layoutOf = (items: readonly Placed[]) => ({ version: 1 as const, items: [...items] });

/** What a project shows: the common layout, or with `own` its own. */
export function shown(items: readonly Placed[] = ITEMS, { revision = 1, own = false }: { revision?: number; own?: boolean } = {}): OverviewLayoutDto {
  const layout = layoutOf(items);
  return own ? { layout, revision, own, common: { layout: layoutOf(ITEMS), revision: 1 } } : { layout, revision: 0, own, common: { layout, revision } };
}

/** The computer saves each layout with the next revision, unless it has another than the one that is replaced. */
export function keepsLayouts(now: OverviewLayoutDto = shown()) {
  const kept = { now, saves: 0 };
  computer.answers({
    'get-overview-layout': () => kept.now,
    'save-overview-layout': (projectId: string | null, layout: OverviewLayoutDto['layout'], revision: number) => {
      const there = projectId === null ? kept.now.common : { ...kept.now, revision: kept.now.own ? kept.now.revision : 0 };
      if (there.revision !== revision) return { stale: true, layout: there.layout, revision: there.revision };
      kept.saves += 1;
      kept.now = projectId === null && !kept.now.own ? shown(layout.items, { revision: revision + 1 }) : { ...kept.now, ...(projectId === null ? { common: { layout, revision: revision + 1 } } : { layout, own: true, revision: revision + 1 }) };
      return { ok: true, revision: revision + 1 };
    },
    'reset-overview-layout': () => {
      kept.now = { layout: kept.now.common.layout, revision: 0, own: false, common: kept.now.common };
      return { ok: true };
    },
  });
  return kept;
}

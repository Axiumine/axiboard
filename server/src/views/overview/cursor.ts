// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the keyboard is among the panels: a panel, and in it one of the entries that can be acted on.
import { isSelectable, type Entry } from './entries';
import type { Panel } from './panel-model';

export interface Place {
  readonly panel: string;
  readonly entry: string | null;
}

export const entriesToStandOn = (panel: Panel | undefined): Entry[] => panel?.entries.filter(isSelectable) ?? [];

/** The place as it is on these panels: the first panel and entry where the one asked for is gone. */
export function placeOn(panels: readonly Panel[], place: Place | null): Place | null {
  const panel = panels.find((one) => one.id === place?.panel) ?? panels[0];
  if (!panel) return null;
  const entries = entriesToStandOn(panel);
  const entry = entries.find((one) => one.key === place?.entry) ?? entries[0];
  return { panel: panel.id, entry: entry?.key ?? null };
}

const firstOf = (panel: Panel, from: 'start' | 'end'): Place => ({ panel: panel.id, entry: entriesToStandOn(panel).at(from === 'start' ? 0 : -1)?.key ?? null });

/** The panel after or before, around the ends. */
export function byPanel(panels: readonly Panel[], place: Place, by: 1 | -1): Place {
  const at = panels.findIndex((panel) => panel.id === place.panel);
  const next = panels[(at + by + panels.length) % panels.length];
  return next ? firstOf(next, 'start') : place;
}

/** The entry after or before; past the ends of its panel, that of the next one. */
export function byEntry(panels: readonly Panel[], place: Place, by: 1 | -1): Place {
  const panel = panels.find((one) => one.id === place.panel);
  const entries = entriesToStandOn(panel);
  const next = entries[entries.findIndex((entry) => entry.key === place.entry) + by];
  if (next) return { panel: place.panel, entry: next.key };
  const other = byPanel(panels, place, by);
  const target = panels.find((one) => one.id === other.panel);
  const from = by === 1 ? 'start' : 'end';
  return target ? firstOf(target, from) : place;
}

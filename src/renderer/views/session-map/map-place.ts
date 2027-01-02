// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the session map is: open or not, as a map or a tree, with which filters, and what is open beside it. How it is
// shown and the filters are kept for the next time.
import { NO_FILTERS, savedFilters } from '../../../../shared/src/session-map/filters';
import type { MapFilters } from '../../../../shared/src/session-map/filters';
import { fieldsOf } from '../../../common/unknown-values';
import { ObservableValue } from '../../state/observable';

export type MapMode = 'map' | 'tree';

export interface MapPlace {
  isOpen: boolean;
  mode: MapMode;
  filters: MapFilters;
  /** The card whose details are shown. */
  chosen: string | null;
  /** The page of the project is beside the map. */
  isBeside: boolean;
  /** A page that a session serves, in the place of the project's. */
  page: string | null;
  /** How much of the window the page beside takes, in hundredths. */
  share: number;
}

const KEPT = 'sessionMap.v1';
export const SHARE_RANGE: readonly [number, number] = [25, 70];
const START: MapPlace = { isOpen: false, mode: 'map', filters: NO_FILTERS, chosen: null, isBeside: false, page: null, share: 46 };

export const asShare = (share: number): number => Math.max(SHARE_RANGE[0], Math.min(SHARE_RANGE[1], share));

function keptPlace(): MapPlace {
  try {
    const { mode, filters, share } = fieldsOf(JSON.parse(localStorage.getItem(KEPT) ?? 'null'));
    return { ...START, mode: mode === 'tree' ? 'tree' : 'map', filters: savedFilters(filters), share: typeof share === 'number' ? asShare(share) : START.share };
  } catch {
    return START;
  }
}

export const mapPlace = new ObservableValue<MapPlace>(keptPlace());

export function setMapPlace(change: Partial<MapPlace>): void {
  const place = { ...mapPlace.get(), ...change };
  mapPlace.set(place);
  const { mode, filters, share } = place;
  const { chosen, hides, showsAlone } = filters;
  try {
    localStorage.setItem(KEPT, JSON.stringify({ mode, share, filters: { chosen, hides, showsAlone } }));
  } catch {
    // Storage that refuses: the map opens next time as it was the last time it could be kept.
  }
}

export const openSessionMap = (): void => setMapPlace({ isOpen: true });

export const closeSessionMap = (): void => setMapPlace({ isOpen: false, isBeside: false, page: null, chosen: null });

/** Its button, which the map leaves in sight. */
export const toggleSessionMap = (): void => (mapPlace.get().isOpen ? closeSessionMap() : openSessionMap());

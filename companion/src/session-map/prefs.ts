// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is chosen on the session map, kept between runs: how it is shown and its filters. The searched text is not kept.
import { create } from 'zustand';

import { loadPrefs, savePrefs } from '@/store/prefs';
import { savedFilters, type MapFilters } from '@axiboard/shared/session-map/filters';
import { isRecord } from '@axiboard/shared/is-record';

const KEY = 'sessionMap';

export type MapMode = 'map' | 'tree';

/** Null while never chosen: a phone starts on the tree, a wider screen on the map. */
export function savedMapPrefs(saved: unknown): { mode: MapMode | null; filters: MapFilters } {
  const value = isRecord(saved) ? saved : {};
  const { mode, filters } = value;
  return { mode: mode === 'map' || mode === 'tree' ? mode : null, filters: savedFilters(filters) };
}

type State = ReturnType<typeof savedMapPrefs> & {
  setMode(mode: MapMode): void;
  setFilters(patch: Partial<MapFilters>): void;
};

export const useMapPrefs = create<State>((set, get) => {
  const keep = () => {
    const { mode, filters } = get();
    const { chosen, hides, showsAlone } = filters;
    savePrefs({ [KEY]: { mode, filters: { chosen, hides, showsAlone } } });
  };
  return {
    ...savedMapPrefs(loadPrefs()[KEY]),
    setMode: (mode) => {
      set({ mode });
      keep();
    },
    setFilters: (patch) => {
      set({ filters: { ...get().filters, ...patch } });
      keep();
    },
  };
});

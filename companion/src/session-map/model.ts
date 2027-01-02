// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as it is looked at: its trees, what the filters leave in sight, where the cards go, and the chain of
// the chosen one.
import { useMemo, useState } from 'react';

import { useMapData } from './data';
import { indexNodes } from './index-nodes';
import { useMapPrefs } from './prefs';
import { filterChoices, seenMap, type MapFilters, type SeenNode } from '@axiboard/shared/session-map/filters';
import { layoutMap } from '@axiboard/shared/session-map/layout';
import { chainOf, isAlone, mapRoots } from '@axiboard/shared/session-map/tree';

/** With a card chosen its chain stays lit; else what the filters leave out is dimmed. */
export const isLit = (chain: ReadonlySet<string>, { node, isDimmed, isVeiled }: SeenNode): boolean => (chain.size ? chain.has(node.id) : !isDimmed || isVeiled);

export function useMapModel() {
  const data = useMapData();
  const saved = useMapPrefs((s) => s.filters);
  const setFilters = useMapPrefs((s) => s.setFilters);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const filters: MapFilters = { ...saved, query };
  const roots = mapRoots(data.facts);
  const index = indexNodes(roots);
  const seen = seenMap(roots, filters);
  const layout = layoutMap(seen.roots);
  const chain = selected ? chainOf(roots, selected) : new Set<string>();
  const choices = filterChoices(roots);
  // Another one whenever a choice changes what is in sight: the map is fitted again.
  const signature = useMemo(() => JSON.stringify([saved.chosen, saved.hides, saved.showsAlone, query]), [saved, query]);
  /** A change of what is in sight leaves no card chosen. */
  const change = (patch: Partial<MapFilters>) => {
    setSelected(null);
    const { query: text, ...kept } = patch;
    if (text !== undefined) setQuery(text);
    if (Object.keys(kept).length) setFilters(kept);
  };
  return { data, filters, change, roots, index, seen, layout, chain, choices, signature, alone: roots.filter(isAlone).length, selected: selected && index.has(selected) ? selected : null, select: setSelected };
}

export type MapModel = ReturnType<typeof useMapModel>;

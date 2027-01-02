// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The view shown of an open table, and the records it gives: its filter, sorting and search.
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { View } from '../../../../../shared/src/workboard/data/model';
import { queryRecords } from '../../../../../shared/src/workboard/data/query';
import { make } from './context';
import type { TableModel, TableState } from './table-model';
import { viewOp } from './view-ops';
import { linesOf } from './rows';

const ALL: View = { id: 'all', name: 'Table', type: 'table' };

export function useView(model: TableModel, state: TableState | null, warn: (message: string) => void, initial?: string) {
  const [viewId, setViewId] = useState<string | null>(null);
  /** The changes to the views of a source, which keeps none. */
  const [local, setLocal] = useState<Readonly<Record<string, Partial<View>>>>({});
  const [search, setSearch] = useState('');
  const wanted = viewId ?? initial;
  const stored = state?.def.views.find((one) => one.id === wanted || one.name === wanted) ?? state?.def.views[0] ?? ALL;
  const view = useMemo<View>(() => ({ ...stored, ...local[stored.id] }), [stored, local]);
  const setView = useCallback(
    (change: Partial<View>): void => {
      if (model.id.startsWith('axiboard:')) setLocal((before) => ({ ...before, [view.id]: { ...before[view.id], ...change } }));
      else make({ model, warn }, [viewOp(view, change)]);
    },
    [model, view, warn],
  );
  // Typing in the search box stays quick on a large table: the records follow it.
  const sought = useDeferredValue(search);
  const records = useMemo(() => (state ? queryRecords(state.def.properties, state.records.values(), { filter: view.filter, sorts: view.sorts, search: sought }) : []), [state, view, sought]);
  const lines = useMemo(() => (state ? linesOf(state.def.properties, view, records) : []), [state, view, records]);
  return { view, setView, setViewId, search, setSearch, records, lines };
}

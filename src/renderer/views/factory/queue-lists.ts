// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work items of the three sources, each read when its tab is first shown, and the order of the keys picked.
import { useCallback, useRef, useState } from 'react';
import type { FactorySource, WorkItem } from '../../../common/factory/types';
import { factoryApi } from './api';
import { errorMessage } from './use-request';

export const SOURCES: readonly FactorySource[] = ['plan', 'todo', 'issue'];

export type Loaded = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; items: WorkItem[] };

export type Lists = Partial<Record<FactorySource, Loaded>>;

async function read(projectId: string, source: FactorySource): Promise<Loaded> {
  try {
    const answer = await factoryApi().getFactoryWorkItems(projectId, source);
    return Array.isArray(answer) ? { status: 'ready', items: answer } : { status: 'error', error: answer.error };
  } catch (cause) {
    return { status: 'error', error: errorMessage(cause) };
  }
}

/** The lists of a project's three sources; `load` reads one, once (a failed one again when asked). */
export function useWorkLists(projectId: string): { lists: Lists; load: (source: FactorySource, again?: boolean) => void } {
  const [lists, setLists] = useState<Lists>({});
  const asked = useRef(new Set<FactorySource>());
  const load = useCallback((source: FactorySource, again = false): void => {
    if (asked.current.has(source) && !again) return;
    asked.current.add(source);
    setLists(previous => ({ ...previous, [source]: { status: 'loading' } }));
    void read(projectId, source).then(loaded => setLists(previous => ({ ...previous, [source]: loaded })));
  }, [projectId]);
  return { lists, load };
}

/** The keys picked, in the order shown (plan, todos, issues), then the ones whose tab was never shown, as they came. */
export function orderedKeys(lists: Lists, picked: ReadonlySet<string>): string[] {
  const shown = SOURCES.flatMap((source) => {
    const loaded = lists[source];
    return loaded?.status === 'ready' ? loaded.items.map(item => item.key) : [];
  }).filter(key => picked.has(key));
  return [...shown, ...[...picked].filter(key => !shown.includes(key))];
}

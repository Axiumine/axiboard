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

/** The source a work item key belongs to (`plan:<id>`), or undefined for a key of no source. */
export function sourceOf(key: string): FactorySource | undefined {
  return SOURCES.find(source => key.startsWith(`${source}:`));
}

/**
 * The keys picked that an item of a list read so far has, in the order shown (plan, todos, issues). A mark of an item that is
 * gone (ticked, deleted) is in no list: it has no row to untick, so it is not run.
 */
export function orderedKeys(lists: Lists, picked: ReadonlySet<string>): string[] {
  return SOURCES.flatMap((source) => {
    const loaded = lists[source];
    return loaded?.status === 'ready' ? loaded.items.map(item => item.key) : [];
  }).filter(key => picked.has(key));
}

/** `keys` with the ones the user ordered first, in their order, then the rest as they were. */
export function inOrder(keys: readonly string[], order: readonly string[]): string[] {
  const first = order.filter(key => keys.includes(key));
  return [...first, ...keys.filter(key => !first.includes(key))];
}

/** `keys` with `key` moved `delta` places (-1 up, 1 down); the same order when it cannot move. */
export function moveKey(keys: readonly string[], key: string, delta: -1 | 1): string[] {
  const from = keys.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= keys.length) return [...keys];
  const next = [...keys];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}

/** The title of the item with `key` in the lists read so far, or the key itself. */
export function titleOf(lists: Lists, key: string): string {
  for (const loaded of Object.values(lists)) {
    const item = loaded.status === 'ready' ? loaded.items.find(one => one.key === key) : undefined;
    if (item) return item.title;
  }
  return key;
}

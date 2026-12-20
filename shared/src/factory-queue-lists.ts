// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work items of the three sources as a screen holds them while it reads them, and the order of the keys the user picked: the
// desktop's queue dialog and the phone's read the same rules. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactorySource } from './factory-types';

const SOURCES: readonly FactorySource[] = ['plan', 'todo', 'issue'];

/** What these rules read of a work item. */
interface Listed {
  key: string;
  title: string;
}

type Loaded<I extends Listed = Listed> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; items: I[] };

type Lists<I extends Listed = Listed> = Partial<Record<FactorySource, Loaded<I>>>;

/** The source a work item key belongs to (`plan:<id>`), or undefined for a key of no source. */
function sourceOf(key: string): FactorySource | undefined {
  return SOURCES.find(source => key.startsWith(`${source}:`));
}

/**
 * The keys picked that an item of a list read so far has, in the order shown (plan, todos, issues). A mark of an item that is
 * gone (ticked, deleted) is in no list: it has no row to untick, so it is not run.
 */
function orderedKeys(lists: Lists, picked: ReadonlySet<string>): string[] {
  return SOURCES.flatMap((source) => {
    const loaded = lists[source];
    return loaded?.status === 'ready' ? loaded.items.map(item => item.key) : [];
  }).filter(key => picked.has(key));
}

/** `keys` with the ones the user ordered first, in their order, then the rest as they were. */
function inOrder(keys: readonly string[], order: readonly string[]): string[] {
  const first = order.filter(key => keys.includes(key));
  return [...first, ...keys.filter(key => !first.includes(key))];
}

/** `keys` with `key` moved `delta` places (-1 up, 1 down); the same order when it cannot move. */
function moveKey(keys: readonly string[], key: string, delta: -1 | 1): string[] {
  const from = keys.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= keys.length) return [...keys];
  const next = [...keys];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}

/** The title of the item with `key` in the lists read so far, or the key itself. */
function titleOf(lists: Lists, key: string): string {
  for (const loaded of Object.values(lists)) {
    const item = loaded.status === 'ready' ? loaded.items.find(one => one.key === key) : undefined;
    if (item) return item.title;
  }
  return key;
}

export { SOURCES, inOrder, moveKey, orderedKeys, sourceOf, titleOf };
export type { Listed, Loaded, Lists };

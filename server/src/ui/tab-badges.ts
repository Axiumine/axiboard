// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number a view's tab carries, as the desktop's Queue tab says how many things of the merge queue wait for the
// user. An area publishes it from a front of its view; the tabs read it. Kept for each engine link.
//
//   useTabBadge('merge-queue.queue', waiting);   // 0 takes it away
import { useEffect } from 'react';
import type { Link } from '../link/link';
import { useShell } from './hooks';
import { createStore, useStore, type Store } from './store';

type Badges = Readonly<Record<string, number>>;

const stores = new WeakMap<Link, Store<Badges>>();

function badgesOf(link: Link): Store<Badges> {
  const made = stores.get(link) ?? createStore<Badges>({});
  stores.set(link, made);
  return made;
}

export function useTabBadge(viewId: string, count: number): void {
  const { link } = useShell();
  useEffect(() => {
    const store = badgesOf(link);
    store.set((was) => ({ ...was, [viewId]: count }));
    return () => store.set((was) => ({ ...was, [viewId]: 0 }));
  }, [link, viewId, count]);
}

/** The tabs, each with its number after its title. */
export function useBadged<T extends { readonly id: string; readonly title: string }>(tabs: readonly T[]): readonly T[] {
  const { link } = useShell();
  const badges = useStore(badgesOf(link));
  return tabs.map((tab) => (badges[tab.id] ? { ...tab, title: `${tab.title} (${badges[tab.id]})` } : tab));
}

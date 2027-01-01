// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages read after the first one of a list. useMore keeps them beside the first, which alone is read again by
// itself, so a list kept fresh asks a server for one page, however many were loaded. useGrown keeps them in the list,
// which is read whole again: as many pages as are shown.
import { useRef, useState } from 'react';
import type { Link, LinkEvent } from '../../link/link';
import { messageOf, useLoaded, useShell, type Loaded } from '../../ui/hooks';

export interface More<P> {
  readonly pages: readonly P[];
  /** Reads one more, one at a time; a read that fails is said. */
  readonly load: (read: () => Promise<P>) => void;
  /** Forgets them: the list is read from its start. */
  readonly drop: () => void;
}

/** `key` names the list: another one has none of these pages. */
export function useMore<P>(key: string): More<P> {
  const { dialogs } = useShell();
  const [kept, setKept] = useState<{ key: string; pages: readonly P[] }>({ key, pages: [] });
  const busy = useRef(false);
  const load = (read: () => Promise<P>): void => {
    if (busy.current) return;
    busy.current = true;
    read()
      .then((page) => setKept((was) => ({ key, pages: [...(was.key === key ? was.pages : []), page] })))
      .catch((error: unknown) => dialogs.notice(messageOf(error), 'error'))
      .finally(() => {
        busy.current = false;
      });
  };
  return { pages: kept.key === key ? kept.pages : [], load, drop: () => setKept({ key, pages: [] }) };
}

/** The items of every page, each once: a new one on the first page moves the others down. */
export function uniqueById<T extends { id: number }>(lists: readonly (readonly T[])[]): T[] {
  const seen = new Set<number>();
  return lists.flat().filter((item) => {
    const first = !seen.has(item.id);
    seen.add(item.id);
    return first;
  });
}

/**
 * The items of a list whose first page is read again by itself, newest first by their number. With later pages loaded,
 * what newer items push off the first page stays, so nothing is missing between it and them.
 */
export function useListed<T extends { id: number }>(first: readonly T[], later: readonly (readonly T[])[]): T[] {
  const head = useRef<readonly T[]>([]);
  const oldest = Math.min(...first.map((item) => item.id));
  head.current = later.length ? uniqueById([first, head.current.filter((item) => item.id < oldest)]) : first;
  return uniqueById([head.current, ...later]);
}

/** How a list is read a page at a time. */
export interface Paging<T> {
  readonly first: (link: Link) => Promise<T>;
  /** The list with the page after those of `list` added to it, or null when it has the last one. */
  readonly after: (link: Link, list: T) => Promise<T> | null;
}

interface Grown<T> {
  readonly list: T;
  readonly pages: number;
}

async function readPages<T>(link: Link, { first, after }: Paging<T>, count: number): Promise<Grown<T>> {
  let list = await first(link);
  let pages = 1;
  while (pages < count) {
    const next = after(link, list);
    if (next === null) break;
    list = await next;
    pages += 1;
  }
  return { list, pages };
}

export interface GrownList<T> extends Loaded<T> {
  /** Reads the next page alone, and adds it. */
  readonly more: () => void;
}

/** As useLoaded, for a list read a page at a time. `key` names the list: another one starts at its first page. */
export function useGrown<T>(key: string, paging: Paging<T>, events: readonly LinkEvent['event'][] = []): GrownList<T> {
  // What is shown, and what the one read asked by `more` adds a page to.
  const shown = useRef<Grown<T>>(undefined);
  const onto = useRef<Grown<T>>(undefined);
  const loaded = useLoaded(
    key,
    async (link) => {
      const kept = onto.current;
      onto.current = undefined;
      const next = kept ? paging.after(link, kept.list) : null;
      if (kept && next !== null) return { list: await next, pages: kept.pages + 1 };
      return readPages(link, paging, shown.current?.pages ?? 1);
    },
    events,
  );
  shown.current = loaded.data;
  const more = (): void => {
    // One page at a time.
    if (loaded.loading) return;
    onto.current = shown.current;
    loaded.reload();
  };
  return { data: loaded.data?.list, error: loaded.error, loading: loaded.loading, reload: loaded.reload, more };
}

/** `next` after `kept`, each item once: a new one on the first page moves the others down a page. */
export function appended<T>(kept: readonly T[], next: readonly T[], idOf: (item: T) => number): T[] {
  const seen = new Set(kept.map(idOf));
  return [...kept, ...next.filter((item) => !seen.has(idOf(item)))];
}

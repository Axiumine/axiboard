// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages read after the first one of a list: the first alone is read again by itself, so a list kept fresh asks a
// server for one page, however many were loaded.
import { useRef, useState } from 'react';
import { messageOf, useShell } from '../../ui/hooks';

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

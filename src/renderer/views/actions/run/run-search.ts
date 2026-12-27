// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search in a job's logs: what is typed, the hits it marks and the one that
// is current.
import * as React from 'react';
import type { Store } from './store';

export interface LogSearch {
  readonly searchRef: React.RefObject<HTMLInputElement | null>;
  readonly hitsLabel: string;
  readonly onSearchText: (text: string) => void;
  readonly onSearchKey: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

interface Searched {
  readonly store: Store;
  readonly repaint: () => void;
  readonly bump: () => void;
  /** Changes with every repaint. */
  readonly version: number;
  readonly kind: string;
}

function hitsText(n: number): string {
  const next = n ? ' · Enter for the next' : '';
  return `${n} result${n === 1 ? '' : 's'}${next}`;
}

/** A document of the tests' fake DOM cannot scroll. */
function reveal(hit: { scrollIntoView?: (options: ScrollIntoViewOptions) => void }): void {
  hit.scrollIntoView?.({ block: 'center' });
}

/** A repaint wipes the mark of the current hit; Enter puts it on the next one (actNextHit). */
function markCurrent(current: number | null): void {
  const hits = document.querySelectorAll('#act-steps .act-hit');
  hits.forEach((h) => h.classList.remove('is-current'));
  const hit = current === null ? null : hits[current];
  if (hit) {
    hit.classList.add('is-current');
    reveal(hit);
  }
}

/** Move the current mark `by` hits on; false when the page has none. */
function stepHit(store: Store, by: number): boolean {
  const hits = document.querySelectorAll('#act-steps .act-hit');
  if (!hits.length) return false;
  store.logHit = ((store.logHit || 0) + by + hits.length) % hits.length;
  store.current = store.logHit;
  return true;
}

export function useLogSearch({ store, repaint, bump, version, kind }: Searched): LogSearch {
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [hitsLabel, setHitsLabel] = React.useState('');
  const searchTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  const onSearchText = (text: string): void => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      store.logSearch = text;
      repaint();
    }, 200);
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (stepHit(store, e.shiftKey ? -1 : 1)) bump();
      return;
    }
    if (e.key !== 'Escape' || !e.currentTarget.value) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.value = '';
    store.logSearch = '';
    repaint();
  };

  // The label under the search counts the marks of the repaint (actUpdateHits); the current one scrolls into view.
  React.useLayoutEffect(() => {
    if (kind !== 'job') return;
    const n = document.querySelectorAll('#act-steps .act-hit').length;
    setHitsLabel(searchRef.current?.value ? hitsText(n) : '');
    markCurrent(store.current);
  }, [version, kind, store]);

  return { searchRef, hitsLabel, onSearchText, onSearchKey };
}

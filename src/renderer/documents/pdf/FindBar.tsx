// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Searching the text of the document.
import type { ReactElement } from 'react';
import type { SearchMatch } from '@embedpdf/engine';
import type { PdfState, Store } from './state';

const MOST_MATCHES = 500;

async function search(store: Store, query: string): Promise<void> {
  const { handle } = store.get();
  store.set({ find: { query, matches: [], at: 0 } });
  if (!handle || !query) return;
  const matches: SearchMatch[] = [];
  let cursor: string | null = null;
  do {
    const slice = await handle.search.query({ text: query, ...(cursor && { cursor }) });
    // Another search was typed meanwhile.
    if (store.get().find?.query !== query) return;
    matches.push(...slice.matches);
    cursor = slice.nextCursor;
    store.set({ find: { query, matches: [...matches], at: 0 } });
  } while (cursor && matches.length < MOST_MATCHES);
}

function step(store: Store, by: 1 | -1): void {
  const { find } = store.get();
  if (!find?.matches.length) return;
  store.set({ find: { ...find, at: (find.at + by + find.matches.length) % find.matches.length } });
}

export function FindBar({ store, state }: Readonly<{ store: Store; state: PdfState }>): ReactElement | null {
  const { find } = state;
  if (!find) return null;
  return (
    <div className="pdf-find" role="search">
      <input
        aria-label="Search the document"
        placeholder="Search…"
        autoFocus
        onChange={(event) => void search(store, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') step(store, event.shiftKey ? -1 : 1);
          if (event.key === 'Escape') store.set({ find: null });
        }}
      />
      <span>{find.matches.length ? `${find.at + 1} of ${find.matches.length}` : find.query && 'No matches'}</span>
      <button type="button" aria-label="Previous match" onClick={() => step(store, -1)}>
        ↑
      </button>
      <button type="button" aria-label="Next match" onClick={() => step(store, 1)}>
        ↓
      </button>
      <button type="button" aria-label="Close search" onClick={() => store.set({ find: null })}>
        ✕
      </button>
    </div>
  );
}

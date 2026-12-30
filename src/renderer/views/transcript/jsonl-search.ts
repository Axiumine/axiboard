// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message search of the transcript viewer, which makes it (viewer.tsx). A leaf, so that a view the viewer imports
// can close it.
import type { MessageSearch } from './message-search';

let search: MessageSearch | null = null;

/** The message search of the viewer, null until it was opened once (the legacy `jsonlSearch`). */
export function getJsonlSearch(): MessageSearch | null {
  return search;
}

export function setJsonlSearch(given: MessageSearch | null): void {
  search = given;
}

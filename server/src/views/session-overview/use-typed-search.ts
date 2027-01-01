// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search field of a page of cards, as the desktop's: the cards follow what is written once the writing pauses. Enter
// keeps the search, Escape ends it, Tab chooses where it looks.
import { useEffect, useRef, useState } from 'react';
import { SEARCH_DEBOUNCE_MS } from '../sessions/use-search';
import { endSearch, runSearch, type PageContext } from './actions';
import { askWhere } from './search';

export interface TypedSearch {
  /** What is written in the field; null while it is closed. */
  readonly typed: string | null;
  readonly open: () => void;
  readonly type: (query: string) => void;
  readonly keep: () => void;
  readonly end: () => void;
  readonly where: () => void;
}

export function useTypedSearch(context: PageContext): TypedSearch {
  const [typed, setTyped] = useState<string | null>(null);
  const latest = useRef(context);
  latest.current = context;
  const { where, messages } = context.overview.prefs;
  useEffect(() => {
    if (typed === null) return undefined;
    let live = true;
    const timer = setTimeout(() => void runSearch(latest.current, typed.trim(), () => live), SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [typed, where, messages]);
  const choose = async (): Promise<void> => {
    const { shell, overview } = latest.current;
    const asked = await askWhere(shell.dialogs, overview.prefs);
    if (asked) overview.save({ ...latest.current.overview.prefs, ...asked });
  };
  return {
    typed,
    open: () => setTyped(context.overview.state.search?.query ?? ''),
    type: setTyped,
    // Enter before the pause must not lose the search.
    keep: () => {
      void runSearch(context, String(typed).trim());
      setTyped(null);
    },
    end: () => {
      setTyped(null);
      endSearch(context);
    },
    where: () => void choose(),
  };
}

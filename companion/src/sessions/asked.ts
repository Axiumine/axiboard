// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a search field asks for, with the buttons of an editor in it (@axiboard/shared/list-search), and what the computer
// finds of it in the messages.
import { useMemo, useState } from 'react';

import { isPreciseSearch, PLAIN_SEARCH, textMatcher, textSearchOf, type FoundSessions, type TextMatcher, type TextSearch } from '@axiboard/shared/list-search';
import { useDebounced } from '@/files/useDebounced';
import { request, useCapability } from '@/store/connection';

export interface Asked {
  /** The text searched, without the spaces around it; '' for no search. */
  query: string;
  options: TextSearch;
  matches: TextMatcher;
}

const NOTHING: TextMatcher = () => false;

/**
 * What the field asks for once typing pauses. A text that is no regular expression is not searched: what was asked before
 * it stays, and `error` says why. A computer that cannot search this way has the plain search alone.
 */
export function useAsked(text: string, chosen: TextSearch, ms: number): { asked: Asked; error: string | null } {
  const options = useCapability('find-sessions') ? chosen : PLAIN_SEARCH;
  const query = useDebounced(text.trim(), ms);
  const { wanted, error } = useMemo(() => {
    const { matches, error: wrong } = textMatcher(query, options);
    return { wanted: { query, options, matches: matches ?? NOTHING }, error: wrong };
  }, [query, options]);
  const [last, setLast] = useState<Asked>(wanted);
  // Set while rendering: the list never shows a frame of what cannot be searched.
  if (error === null && last !== wanted) setLast(wanted);
  return { asked: error === null ? wanted : last, error };
}

/** The sessions whose messages hold what was asked: with a button on the computer reads them itself, else as `plain` asks. */
export async function findInMessages({ query, options }: Asked, plain: () => Promise<string[]>): Promise<FoundSessions> {
  return isPreciseSearch(options) ? request('find-sessions', [query, textSearchOf(options)]) : { ids: await plain() };
}

/** What sets one search apart from another, in the key of its answer. */
export const searchKey = ({ query, options }: Asked): readonly unknown[] => [query, options.matchCase, options.wholeWord, options.isRegex];

/** The ids of an answer, and what kept the computer from searching. */
export const idsIn = (found: FoundSessions | undefined): string[] => (found && 'ids' in found ? found.ids : []);
export const errorIn = (found: FoundSessions | undefined): string | null => (found && 'error' in found ? found.error : null);

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { request, useCapability, useConnection } from '@/store/connection';
import { useDebounced } from './useDebounced';

/** What the computer's search index holds besides the sessions: the plans, the agent files, and the files opened in the app. */
export type ContentType = 'plan' | 'memory' | 'opened';

const PAUSE_MS = 250;

/**
 * The plans or files whose title or text holds `query`, by the id the index
 * gives them (a plan's key, a file's path). Null while nothing is searched for,
 * and until the computer has answered for these words: the names are looked at
 * here meanwhile.
 */
export function useContentMatches(types: readonly ContentType[], query: string): ReadonlySet<string> | null {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('search');
  const wanted = query.trim();
  const settled = useDebounced(wanted, PAUSE_MS);
  const { data } = useQuery({
    queryKey: ['content-search', types, settled],
    queryFn: async () => {
      const found = (await Promise.all(types.map((type) => request('search', [type, settled, false])))) as ({ id: string }[] | null)[];
      return found.flatMap((rows) => rows ?? []).map(({ id }) => id);
    },
    enabled: online && supported && !!settled,
  });
  return useMemo(() => (data && settled === wanted ? new Set(data) : null), [data, settled, wanted]);
}

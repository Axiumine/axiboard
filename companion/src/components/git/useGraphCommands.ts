// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of Find and of the branches shown, and the commands of the desktop's bar that open a menu entry.
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { findRows } from '@/git/history-find';
import type { GraphData, RepoRow } from '@/git/multi-history';
import { request } from '@/store/connection';
import { splitVcsId } from '@axiboard/shared/vcs-id';

/** The branches chosen for each folder's history: every one until the user picks. */
export function useBranchChoice() {
  const [chosen, setChosen] = useState<Record<string, string[] | 'all'>>({});
  return { chosen, choose: (folder: string, next: string[] | 'all') => setChosen((all) => ({ ...all, [folder]: next })) };
}

export function useGraphFind(history: readonly RepoRow[], show: (hash: string) => void) {
  const [query, setQuery] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const matches = findRows(history, query ?? '');
  const index = matches.length ? Math.min(at, matches.length - 1) : 0;
  return {
    open: query !== null,
    query: query ?? '',
    matches: matches.length,
    at: index,
    found: matches[index],
    start: () => setQuery(''),
    close: () => setQuery(null),
    ask: (text: string) => {
      setQuery(text);
      setAt(0);
      const first = findRows(history, text)[0];
      if (first) show(first);
    },
    step: (by: number) => {
      if (!matches.length) return;
      const next = (index + by + matches.length) % matches.length;
      setAt(next);
      show(matches[next]!);
    },
  };
}

/** The branches and remote branches to choose among: kept while a choice leaves some rows out. */
export function useBranchNames(data: GraphData | undefined, history: readonly RepoRow[]): string[] {
  const [seen, setSeen] = useState<string[]>([]);
  const remote = history.flatMap((row) => (row.refs?.remotes ?? []).map((ref) => `${ref.remote}/${ref.name}`));
  const missing = [...(data?.refs?.heads.map((head) => head.name) ?? []), ...remote].filter((name) => !seen.includes(name));
  if (missing.length) setSeen([...seen, ...new Set(missing)]);
  return seen;
}

/** A terminal in the repository's folder, as the desktop's bar opens one. */
export async function openRepoTerminal(projectId: string, folder: string): Promise<void> {
  try {
    const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode: 'new', projectPath: folder, projectId: splitVcsId(projectId).projectId, runtime: 'terminal' }]);
    if (result.sessionId) router.push({ pathname: '/session/[id]', params: { id: result.sessionId, tab: 'terminal' } });
    else Alert.alert('Could not open a terminal', result.error);
  } catch (error) {
    Alert.alert('Could not open a terminal', (error as Error).message);
  }
}

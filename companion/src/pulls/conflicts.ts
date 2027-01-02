// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of a pull request (GitLab: merge request) as the computer reads them, the choices made to resolve them,
// and the push. The choices are about the two commits that were merged: they are kept while the app runs, so leaving the
// screen loses none, and with other commits they start anew.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { create } from 'zustand';

import { queryClient } from '@/remote/query';
import { onComputerChange, useConnection } from '@/store/connection';
import { ask } from '@/worktrees/queries';
import type { BlockChoice, Conflicts, ConflictsAnswer, ConflictsAsk, FileChoice, ResolveAnswer } from '@axiboard/shared/remote/dto-conflicts';

// The computer fetches the two branches before it merges them, and a push may wait for a hook.
const READ_TIMEOUT_MS = 120_000;
const PUSH_TIMEOUT_MS = 300_000;

/** Whose conflicts: the request, the branch it goes into and its own. */
export type ConflictsOf = ConflictsAsk & { projectId: string; folder: string; branch: string };

const keyOf = ({ projectId, folder, forge, remote, number, base }: ConflictsOf) => ['pull-conflicts', projectId, folder, forge, remote ?? '', number, base];
const askOf = ({ forge, remote, number, base }: ConflictsOf): ConflictsAsk => ({ forge, remote: remote ?? null, number, base });

export function useConflicts(of: ConflictsOf) {
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({
    queryKey: keyOf(of),
    queryFn: () => ask<ConflictsAnswer & { ok?: boolean; error?: string }>('get-pull-conflicts', [of.projectId, of.folder, askOf(of)], READ_TIMEOUT_MS),
    enabled: online,
    staleTime: 0,
    // Read as the screen opens and when it is asked for, never under the choices being made.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** The files in conflict, when they were read already: a session started to resolve them is told. */
export function knownFiles(of: ConflictsOf): string[] {
  const found = queryClient.getQueryData<ConflictsAnswer>(keyOf(of));
  return found && 'files' in found ? found.files.map((file) => file.path) : [];
}

/** What was chosen about one merge, and what came of it. */
export type Resolution = { drafts: ReadonlyMap<string, BlockChoice>; pushing: boolean; sent: ResolveAnswer | null };

const NOTHING: Resolution = { drafts: new Map(), pushing: false, sent: null };

const useResolutions = create<{ byMerge: Record<string, Resolution> }>(() => ({ byMerge: {} }));
onComputerChange(() => useResolutions.setState({ byMerge: {} }));

const mergeKey = (of: ConflictsOf, { commits }: Conflicts): string => [...keyOf(of), commits.base, commits.head].join('\n');
const patch = (key: string, change: (was: Resolution) => Partial<Resolution>) => useResolutions.setState(({ byMerge }) => ({ byMerge: { ...byMerge, [key]: { ...(byMerge[key] ?? NOTHING), ...change(byMerge[key] ?? NOTHING) } } }));

export const useResolution = (of: ConflictsOf, found: Conflicts): Resolution => useResolutions((s) => s.byMerge[mergeKey(of, found)] ?? NOTHING);

export const choose = (of: ConflictsOf, found: Conflicts, key: string, choice: BlockChoice) => patch(mergeKey(of, found), ({ drafts }) => ({ drafts: new Map(drafts).set(key, choice) }));

/** The choices of this merge are forgotten: the conflicts are read anew. */
export const startAgain = (of: ConflictsOf, found: Conflicts) => patch(mergeKey(of, found), () => NOTHING);

/** Commits the merge with these choices and pushes it to the request's branch. */
export async function pushResolution(of: ConflictsOf, found: Conflicts, files: FileChoice[]): Promise<void> {
  const key = mergeKey(of, found);
  patch(key, () => ({ pushing: true, sent: null }));
  const sent = await ask<ResolveAnswer & { ok?: boolean; error?: string }>('resolve-pull-conflicts', [of.projectId, of.folder, { ...askOf(of), commits: found.commits, files }], PUSH_TIMEOUT_MS);
  patch(key, () => ({ pushing: false, sent }));
}

/** The screen of the conflicts; `hand` has the choices in it. */
export function openConflicts({ projectId, folder, forge, remote, number, base, branch }: ConflictsOf, hand: boolean): void {
  router.push({ pathname: '/pulls/conflicts', params: { projectId, folder, forge, remote: remote ?? '', number: String(number), base, branch, hand: hand ? '1' : '' } });
}

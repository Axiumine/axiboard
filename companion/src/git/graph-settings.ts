// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's settings on the computer: a repository's own, and the preferences for all of them.
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { request, useCapability, useConnection } from '@/store/connection';

export type RepoConfig = {
  customDisplayName?: string | null;
  issueLinking?: { regex?: string; url?: string; useGlobally?: boolean } | null;
  commitsOrder?: string;
  onLoadShowSpecificBranches?: string[];
  fetchAvatars?: boolean | null;
  perRemoteVisibility?: Record<string, boolean>;
  [flag: string]: unknown;
};
export type Preferences = Record<string, unknown>;
export type Remote = { name: string; url?: string };

type Answer = { ok?: boolean; error?: string };

/** A method of the computer, with its refusal as an error. */
export async function call<T extends Answer>(method: Parameters<typeof request>[0], params: unknown[], timeoutMs?: number): Promise<T> {
  const answer = await request<T>(method, params, timeoutMs ? { timeoutMs } : undefined);
  if (answer?.error) throw new Error(answer.error);
  return answer;
}

/** Runs something on the computer and says what went wrong under `title`. Resolves whether it went through. */
export async function attempt(title: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    Alert.alert(title, error instanceof Error ? error.message : String(error));
    return false;
  }
}

const configKey = (projectId: string, folder: string) => ['git-graph-config', projectId, folder];
const readConfig = (projectId: string, folder: string) => ({
  queryKey: configKey(projectId, folder),
  queryFn: () => call<Answer & { config?: RepoConfig }>('get-git-graph-repo-config', [projectId, folder]),
});

/** The settings of each of these repositories, for the graph to be read as they say. */
export function useRepoConfigs(projectId: string, folders: readonly string[]): (RepoConfig | undefined)[] {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-git-graph-repo-config');
  return useQueries({
    queries: folders.map((folder) => ({ ...readConfig(projectId, folder), enabled: online && supported })),
    combine: (results) => results.map((result) => result.data?.config),
  });
}

/** What get-project-git-graph is asked for, as the repository's settings say. */
export function graphOptions(config: RepoConfig | undefined) {
  const on = (key: string) => config?.[key] !== false;
  return {
    order: config?.commitsOrder || 'date',
    showRemote: on('showRemoteBranches'),
    showTags: on('showTags'),
    showStashes: on('showStashes'),
    showUncommittedChanges: on('showUncommittedChanges'),
    includeReflogCommits: !!config?.includeCommitsMentionedByReflogs,
    firstParentOnly: !!config?.onlyFollowFirstParent,
  };
}

export function useRepoSettings(projectId: string, folder: string) {
  const online = useConnection((s) => s.status.state === 'online');
  const client = useQueryClient();
  const config = useQuery({ ...readConfig(projectId, folder), enabled: online });
  const remotes = useQuery({ queryKey: ['git-remotes', projectId, folder], queryFn: () => call<Answer & { remotes?: Remote[] }>('get-git-graph-remotes', [projectId, folder]), enabled: online, refetchOnMount: 'always' });
  const patch = async (change: RepoConfig) => {
    await attempt('Repository settings', () => call('set-git-graph-repo-config', [projectId, folder, change]));
    await client.invalidateQueries({ queryKey: configKey(projectId, folder) });
  };
  return { config, remotes, patch };
}

export function useGlobalPreferences() {
  const online = useConnection((s) => s.status.state === 'online');
  const client = useQueryClient();
  const read = useQuery({ queryKey: ['git-graph-preferences'], queryFn: () => call<Answer & { preferences?: Preferences }>('get-git-graph-global-preferences', []), enabled: online });
  const patch = async (change: Preferences) => {
    const done = await attempt('Global preferences', () => call('set-git-graph-global-preferences', [change]));
    await client.invalidateQueries({ queryKey: ['git-graph-preferences'] });
    return done;
  };
  return { read, patch };
}

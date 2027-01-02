// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The history of the repositories shown (get-project-git-graph, once for each folder), merged newest first, with each
// repository's own Git Graph settings, and more of it on demand.
import { graphOptions, type RepoConfig } from '@axiboard/shared/git-graph-options';
import { grownLimits, initialLimit, mergeSlices, morePlan, sliceInfo, type Merged, type Slice } from '@axiboard/shared/git-multi-history';
import type { GraphData } from '@axiboard/shared/remote/dto-git';
import { useMemo, useRef } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useLoaded, type Loaded } from '../../ui/hooks';
import { useFolderChanges } from './repos';
import type { Versions } from './vcs';

export interface Read {
  readonly slices: readonly Slice[];
  readonly configs: Readonly<Record<string, RepoConfig>>;
  /** The lane colours of the computer's preferences; none when it has none. */
  readonly palette: readonly string[];
  /** What the user set the dialogs of the actions to start from. */
  readonly defaults: unknown;
}

export interface History {
  readonly read: Loaded<Read>;
  readonly merged: Merged;
  readonly infos: Readonly<Record<string, ReturnType<typeof sliceInfo>>>;
  readonly errors: readonly { folder: string; error: string }[];
  readonly loadMore: () => void;
}

async function configOf(link: Link, id: string, folder: string): Promise<RepoConfig> {
  if (!link.has('get-git-graph-repo-config')) return {};
  const answer = await link.request('get-git-graph-repo-config', id, folder).catch(() => null);
  return answer?.config ?? {};
}

/** An error comes with nothing beside it. */
const NO_HISTORY: GraphData = { hasMore: false, commits: [], stashes: [], uncommitted: null, refs: null };

async function sliceOf(link: Link, id: string, asked: { folder: string; limit: number; config: RepoConfig }): Promise<Slice> {
  const { folder, limit, config } = asked;
  const options = { limit, branches: 'all' as const, ...graphOptions(config) };
  const answer = await link.request('get-project-git-graph', id, folder, options).catch((error: unknown) => ({ error: messageOf(error) }));
  return { folder, data: { ...NO_HISTORY, ...answer }, limit };
}

async function preferencesOf(link: Link): Promise<Pick<Read, 'palette' | 'defaults'>> {
  const answer = link.has('get-git-graph-global-preferences') ? await link.request('get-git-graph-global-preferences').catch(() => null) : null;
  return { palette: answer?.preferences?.graphColours ?? [], defaults: answer?.preferences?.['dialogDefaults'] };
}

async function readHistory(link: Link, id: string, folders: readonly string[], limits: Readonly<Record<string, number>>): Promise<Read> {
  const first = initialLimit(folders.length);
  const configured = await Promise.all(folders.map(async (folder) => ({ folder, limit: limits[folder] ?? first, config: await configOf(link, id, folder) })));
  const slices = await Promise.all(configured.map((asked) => sliceOf(link, id, asked)));
  return { slices, configs: Object.fromEntries(configured.map(({ folder, config }) => [folder, config])), ...(await preferencesOf(link)) };
}

const NOTHING: Read = { slices: [], configs: {}, palette: [], defaults: null };

export function useHistory(versions: Versions, folders: readonly string[]): History {
  const limits = useRef<Record<string, number>>({});
  const key = folders.join('\n');
  const read = useLoaded(`git-graph:${versions.id}\n${key}`, async (link) => (folders.length ? await readHistory(link, versions.id, folders, limits.current) : NOTHING));
  useFolderChanges(folders, read.reload);
  const slices = (read.data ?? NOTHING).slices;
  const merged = useMemo(() => mergeSlices(slices), [slices]);
  const infos = useMemo(() => Object.fromEntries(slices.map((slice) => [slice.folder, sliceInfo(slice.data)])), [slices]);
  const errors = slices.flatMap((slice) => (slice.data?.error ? [{ folder: slice.folder, error: slice.data.error }] : []));
  const loadMore = (): void => {
    const plan = morePlan(slices, merged.held);
    if (!plan.length || read.loading) return;
    limits.current = grownLimits(limits.current, plan, initialLimit(folders.length));
    read.reload();
  };
  return { read, merged, infos, errors, loadMore };
}

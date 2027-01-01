// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The history of the repositories shown (get-project-git-graph, once for each folder), merged newest first, with each
// repository's own Git Graph settings and the branches and tags picked for it, and more of it on demand. It is read with
// the computer's own channel: a phone's takes no selection of more than a thousand names.
import { graphOptions, type RepoConfig } from '@axiboard/shared/git-graph-options';
import { openingSelection, type RefSelection } from '@axiboard/shared/git-graph-refs';
import { grownLimits, initialLimit, mergeSlices, morePlan, sliceInfo, type Merged, type Slice } from '@axiboard/shared/git-multi-history';
import { isList } from '@axiboard/shared/is-record';
import type { GraphData } from '@axiboard/shared/remote/dto-git';
import { useMemo, useRef, useState } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useLoaded, type Loaded } from '../../ui/hooks';
import { graphSettings, readSettings, type GraphSettings } from './graph-settings';
import { useFolderChanges } from './repos';
import type { Versions } from './vcs';

export interface Read {
  readonly slices: readonly Slice[];
  readonly configs: Readonly<Record<string, RepoConfig>>;
  readonly settings: GraphSettings;
}

export interface History {
  readonly read: Loaded<Read>;
  readonly merged: Merged;
  readonly infos: Readonly<Record<string, ReturnType<typeof sliceInfo>>>;
  readonly errors: readonly { folder: string; error: string }[];
  readonly settings: GraphSettings;
  readonly slices: readonly Slice[];
  readonly configs: Readonly<Record<string, RepoConfig>>;
  /** The branches a repository shows now. */
  readonly branchesOf: (folder: string) => RefSelection;
  /** A repository's branches were picked: they hold over what was read before. */
  readonly choose: (folder: string, branches: RefSelection) => void;
  readonly loadMore: () => void;
}

/** What the History knows before it reads. */
export interface Known {
  /** The branch checked out in each folder. */
  readonly heads: Readonly<Record<string, string | undefined>>;
  readonly tagsOf: (folder: string) => RefSelection;
}

/** What holds of a repository over its saved selection: what its settings opened it with, or the last pick. */
type Held = Map<string, RefSelection | null>;

/** Git and Mercurial of one folder have branches of their own. */
const heldAs = (id: string, folder: string): string => `${id}\n${folder}`;

export function selectionNow(held: Held, as: string, config: RepoConfig | undefined): RefSelection {
  const saved = config?.['branchDropdownSelection'];
  const kept: RefSelection = isList(saved) ? saved.filter((name): name is string => typeof name === 'string') : 'all';
  return held.get(as) ?? kept;
}

async function configOf(link: Link, id: string, folder: string): Promise<RepoConfig> {
  if (!link.has('get-git-graph-repo-config')) return {};
  const answer = await link.request('get-git-graph-repo-config', id, folder).catch(() => null);
  return answer?.config ?? {};
}

/** An error comes with nothing beside it. */
const NO_HISTORY: GraphData = { hasMore: false, commits: [], stashes: [], uncommitted: null, refs: null };

interface Asking extends Known {
  readonly limits: Readonly<Record<string, number>>;
  readonly first: number;
  readonly held: Held;
}

async function readRepo(link: Link, id: string, folder: string, asking: Asking): Promise<{ folder: string; config: RepoConfig; slice: Slice }> {
  const config = await configOf(link, id, folder);
  // What the settings open a repository with is taken once, when it is first read.
  const as = heldAs(id, folder);
  if (!asking.held.has(as)) asking.held.set(as, openingSelection(config, asking.heads[folder]));
  const limit = asking.limits[folder] ?? asking.first;
  const options = { limit, branches: selectionNow(asking.held, as, config), tags: asking.tagsOf(folder), ...graphOptions(config) };
  const answer = await link.computer('get-project-git-graph', id, folder, options).catch((error: unknown) => ({ error: messageOf(error) }));
  return { folder, config, slice: { folder, data: { ...NO_HISTORY, ...answer }, limit } };
}

async function readHistory(link: Link, id: string, folders: readonly string[], asking: Omit<Asking, 'first'>): Promise<Read> {
  const settings = await readSettings(link);
  const first = initialLimit(folders.length, settings.initialLoad);
  const repos = await Promise.all(folders.map((folder) => readRepo(link, id, folder, { ...asking, first })));
  return { slices: repos.map((repo) => repo.slice), configs: Object.fromEntries(repos.map((repo) => [repo.folder, repo.config])), settings };
}

const NOTHING: Read = { slices: [], configs: {}, settings: graphSettings(undefined) };

export function useHistory(versions: Versions, folders: readonly string[], known: Known): History {
  const limits = useRef<Record<string, number>>({});
  const held = useRef<Held>(new Map());
  const [, redraw] = useState(0);
  const key = folders.join('\n');
  const read = useLoaded(`git-graph:${versions.id}\n${key}`, async (link) => (folders.length ? await readHistory(link, versions.id, folders, { ...known, limits: limits.current, held: held.current }) : NOTHING));
  useFolderChanges(folders, read.reload);
  const { slices, configs, settings } = read.data ?? NOTHING;
  const merged = useMemo(() => mergeSlices(slices), [slices]);
  const infos = useMemo(() => Object.fromEntries(slices.map((slice) => [slice.folder, sliceInfo(slice.data)])), [slices]);
  const errors = slices.flatMap((slice) => (slice.data?.error ? [{ folder: slice.folder, error: slice.data.error }] : []));
  const loadMore = (): void => {
    const plan = morePlan(slices, merged.held);
    if (!plan.length || read.loading) return;
    limits.current = grownLimits(limits.current, plan, initialLimit(folders.length, settings.initialLoad), settings.loadMore);
    read.reload();
  };
  const choose = (folder: string, branches: RefSelection): void => {
    held.current.set(heldAs(versions.id, folder), branches);
    redraw((turn) => turn + 1);
  };
  return { read, merged, infos, errors, settings, slices, configs, loadMore, choose, branchesOf: (folder) => selectionNow(held.current, heldAs(versions.id, folder), configs[folder]) };
}

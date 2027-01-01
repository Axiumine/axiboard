// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings the History applies: the preferences of the graph for every repository, with the desktop's defaults, and
// what a repository's own settings say of its rows.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { Link } from '../../link/link';

export interface GraphSettings {
  /** The columns shown. */
  readonly date: boolean;
  readonly author: boolean;
  readonly commit: boolean;
  readonly dateFormat: string;
  readonly byCommitDate: boolean;
  /** A local branch and the remote one of its name share a label. */
  readonly combine: boolean;
  readonly markdown: boolean;
  /** The files of a commit as a tree of folders. */
  readonly tree: boolean;
  readonly compact: boolean;
  readonly initialLoad: number;
  readonly loadMore: number;
  /** The end of the list loads more by itself. */
  readonly automatic: boolean;
  /** Authors' pictures, for the repositories that say nothing of their own. */
  readonly avatars: boolean;
  readonly palette: readonly string[];
  /** The entries of a file's menu the preferences hide: those set to false (contextMenuActionsVisibility). */
  readonly fileActions: Readonly<Record<string, unknown>>;
}

/** The most the computer sends at once. */
const MOST = 5000;

const counted = (value: unknown, fallback: number): number => (typeof value === 'number' && value >= 1 ? Math.min(MOST, Math.floor(value)) : fallback);

const colours = (value: unknown): string[] => (isList(value) ? value.filter((one): one is string => typeof one === 'string') : []);

const fields = (value: unknown): Readonly<Record<string, unknown>> => (isRecord(value) ? value : {});

export function graphSettings(preferences: unknown): GraphSettings {
  const prefs = fields(preferences);
  const columns = fields(prefs['columnVisibility']);
  const format = prefs['dateFormat'];
  return {
    date: columns['date'] !== false,
    author: columns['author'] !== false,
    commit: columns['commit'] !== false,
    dateFormat: typeof format === 'string' ? format : 'date-time',
    byCommitDate: prefs['dateType'] === 'commit',
    combine: prefs['combineLocalAndRemoteBranchLabels'] !== false,
    markdown: prefs['markdownRendering'] !== false,
    tree: prefs['fileViewType'] !== 'list',
    compact: prefs['compactFolders'] !== false,
    initialLoad: counted(prefs['initialLoad'], 300),
    loadMore: counted(prefs['loadMore'], 100),
    automatic: prefs['loadMoreAutomatically'] !== false,
    avatars: prefs['fetchAvatars'] === true,
    palette: colours(prefs['graphColours']),
    fileActions: fields(fields(prefs['contextMenuActionsVisibility'])['commitDetailsViewFile']),
  };
}

/** The preferences as the engine has them; the defaults when it cannot tell. */
export async function readSettings(link: Link): Promise<GraphSettings> {
  if (!link.has('get-git-graph-global-preferences')) return graphSettings(undefined);
  const answer = await link.request('get-git-graph-global-preferences').catch(() => null);
  return graphSettings(answer?.preferences);
}

export interface RepoLook {
  readonly muteMerge: boolean;
  readonly muteOthers: boolean;
  readonly avatars: boolean;
}

export function repoLook(config: RepoConfig | undefined, settings: GraphSettings): RepoLook {
  const avatars = config?.['fetchAvatars'];
  return {
    muteMerge: config?.['muteMergeCommits'] !== false,
    muteOthers: config?.['muteNonAncestors'] === true,
    avatars: typeof avatars === 'boolean' ? avatars : settings.avatars,
  };
}

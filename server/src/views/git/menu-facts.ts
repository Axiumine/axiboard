// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the menu of a row and its dialogs are made from: the repository's remotes, the user's preferences, and for a
// menu what is checked out and what the History has read.
import { isRecord } from '@axiboard/shared/is-record';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { plainRow, sliceInfo, type RepoRow, type Slice } from '@axiboard/shared/git-multi-history';
import type { GraphData, Repository } from '@axiboard/shared/remote/dto-git';
import type { Link } from '../../link/link';
import { defaultsOf } from './action-dialog';
import { readCheckout, type Checkout } from './checkout';
import { refused } from './failure';
import type { DialogFacts } from './commit-dialogs';

interface Remote {
  readonly name: string;
  readonly url?: string | undefined;
}

interface RemoteFacts extends DialogFacts {
  readonly remoteList: readonly Remote[];
  readonly preferences: Readonly<Record<string, unknown>>;
}

export interface MenuFacts extends RemoteFacts {
  readonly head: Checkout;
  /** The rows of the row's repository, with git's own hashes. */
  readonly rows: readonly RepoRow[];
  readonly refs: GraphData['refs'] | undefined;
  readonly config: RepoConfig;
  /** There are files git does not track: Clean is offered. */
  readonly untracked: boolean;
}

interface Asked {
  readonly link: Link;
  readonly id: string;
  readonly folder: string;
  readonly hg: boolean;
}

async function preferencesOf(link: Link): Promise<Readonly<Record<string, unknown>>> {
  if (!link.has('get-git-graph-global-preferences')) return {};
  const answer = await link.request('get-git-graph-global-preferences').catch(() => null);
  return isRecord(answer?.preferences) ? answer.preferences : {};
}

/** The repository's remotes. Throws the computer's words when it cannot read them. */
export async function remotesOf({ link, id, folder }: Asked): Promise<readonly Remote[]> {
  return refused(await link.request('get-git-graph-remotes', id, folder)).remotes ?? [];
}

/** Remotes that cannot be read are none, unless `reading` says so otherwise; the defaults hold where no preference does. */
export async function readRemoteFacts(asked: Asked, reading: Promise<readonly Remote[]> = remotesOf(asked).catch(() => [])): Promise<RemoteFacts> {
  const [remoteList, preferences] = await Promise.all([reading, preferencesOf(asked.link)]);
  return { hg: asked.hg, defaults: defaultsOf(preferences), remotes: remoteList.map((remote) => remote.name), remoteList, preferences };
}

/** What the History has read of the repositories. */
interface Read {
  readonly slices: readonly Slice[];
  readonly configs: Readonly<Record<string, RepoConfig>>;
  readonly rows: readonly RepoRow[];
}

const dataOf = ({ slices }: Read, folder: string): GraphData | undefined => slices.find((slice) => slice.folder === folder)?.data;

/** What is checked out, as the History showed it when the computer cannot say now. */
async function headOf(asked: Asked, read: Read): Promise<Checkout> {
  const { link, id, folder } = asked;
  return readCheckout(link, id, folder).catch(() => ({ branch: sliceInfo(dataOf(read, folder)).currentBranch, head: '' }));
}

export async function readMenuFacts(asked: Asked, read: Read, repos: readonly Repository[]): Promise<MenuFacts> {
  const [remotes, head] = await Promise.all([readRemoteFacts(asked), headOf(asked, read)]);
  const { folder } = asked;
  const untracked = repos.find((repo) => repo.path === folder)?.changes?.some((change) => change.status === 'untracked') === true;
  return { ...remotes, head, rows: read.rows.filter((row) => row.folder === folder).map(plainRow), refs: dataOf(read, folder)?.refs, config: read.configs[folder] ?? {}, untracked };
}

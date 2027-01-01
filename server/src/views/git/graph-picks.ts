// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is picked in the History's Branches list and kept: a repository's branches and Show Remote in its own settings,
// as the desktop keeps them; its tags and the order of the names on this terminal.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import type { RefSelection } from '@axiboard/shared/git-graph-refs';
import { isList, isRecord } from '@axiboard/shared/is-record';
import { useContext } from 'react';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { preference, PreferencesContext, usePreference } from '../../ui/preferences';
import { attempt, refused } from './failure';

/** The tags picked, by project and folder; a repository that is not there shows every one. */
type Tags = Readonly<Record<string, readonly string[]>>;

const names = (value: unknown): string[] | null => (isList(value) ? value.filter((name): name is string => typeof name === 'string') : null);

function tagsRead(stored: unknown): Tags | undefined {
  if (!isRecord(stored)) return undefined;
  return Object.fromEntries(
    Object.entries(stored).flatMap(([key, value]): [string, string[]][] => {
      const list = names(value);
      return list ? [[key, list]] : [];
    }),
  );
}

const TAGS = preference<Tags>('graphTags', {}, tagsRead);
const SORT = preference<number>('graphRefSort', 1, (stored) => (stored === -1 || stored === 1 ? stored : undefined));

export interface Picks {
  /** 1 for A to Z, -1 for Z to A. */
  readonly sort: number;
  readonly turnSort: () => void;
  readonly tagsOf: (folder: string) => RefSelection;
  readonly keepTags: (folder: string, tags: RefSelection) => void;
}

export function useRefPicks(projectId: string): Picks {
  const preferences = useContext(PreferencesContext);
  const [sort, setSort] = usePreference(SORT);
  const key = (folder: string): string => `${projectId}\n${folder}`;
  return {
    sort,
    turnSort: () => setSort(-sort),
    // Read when asked: the history is read again before the screen is drawn.
    tagsOf: (folder) => {
      const kept = preferences.get(TAGS)[key(folder)];
      return kept ? [...kept] : 'all';
    },
    keepTags: (folder, tags) => {
      const others = Object.entries(preferences.get(TAGS)).filter(([one]) => one !== key(folder));
      const own: [string, readonly string[]][] = tags === 'all' ? [] : [[key(folder), tags]];
      preferences.set(TAGS, Object.fromEntries([...others, ...own]));
    },
  };
}

export interface Saving {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly id: string;
}

async function saveRepo({ link, dialogs, id }: Saving, folder: string, patch: RepoConfig): Promise<void> {
  await attempt(dialogs, 'Repository settings', async () => refused(await link.request('set-git-graph-repo-config', id, folder, patch)));
}

export type RefTab = 'branches' | 'tags';

export interface Change {
  readonly folder: string;
  readonly next: RefSelection;
}

export interface Picking extends Saving {
  readonly keepTags: Picks['keepTags'];
  readonly choose: (folder: string, branches: RefSelection) => void;
  readonly reload: () => void;
}

/** Keeps what was picked of repositories, and reads the History again. */
export async function pickRefs(picking: Picking, tab: RefTab, changes: readonly Change[]): Promise<void> {
  for (const { folder, next } of changes) {
    if (tab === 'tags') {
      picking.keepTags(folder, next);
      continue;
    }
    picking.choose(folder, next);
    await saveRepo(picking, folder, { branchDropdownSelection: next });
  }
  picking.reload();
}

/** Show Remote applies to every repository shown. */
export async function showRemote(picking: Picking, folders: readonly string[], on: boolean): Promise<void> {
  for (const folder of folders) await saveRepo(picking, folder, { showRemoteBranches: on });
  picking.reload();
}

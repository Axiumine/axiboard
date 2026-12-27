// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The worktrees of the project's repositories, with the sessions that run in them, and which are on a branch that is
// merged. That is told from the repository alone: no server is asked, so a branch only GitHub knows to be merged is not
// among them, and nothing is that has work of its own.
import fs from 'node:fs';
import path from 'node:path';
import type { MergedItem, MergedSource, WorktreeItem, WorktreesSource } from '../../../../shared/src/overview/sources-git';
import { present } from '../../../common/present';
import { mapLimit } from '../../disk-usage';
import { defaultBranch, mergedBranches, run } from '../../git';
import { isInside } from '../../real-path';
import { isContentIn, isFresh, localNameOf } from '../../worktree-merged';
import type { GitWorktree } from '../../worktrees';
import { realPlaceOf } from '../folder-look';
import { readCheckout, readWorktrees, withScratchObjects, type CheckoutStatus, type Within } from '../git-read';
import type { RunningSession } from '../project-sessions';
import type { SourceReader } from '../reading';
import { readParts, type PartRead } from '../repo-parts';
import { NO_REPOSITORIES } from './git';

/** Of the worktrees that are not folders of the project only the commits are watched, so their files are looked at again every 2 minutes. */
const WORKTREES_MS = 2 * 60_000;
const MERGED_MS = 10 * 60_000;
const AT_ONCE = 3;
/** The worktrees whose files are looked at; of any other it is not known whether something in it is modified. */
const LOOKED_AT = 60;

const isThere = (folder: string): Promise<boolean> =>
  fs.promises.access(folder).then(
    () => true,
    () => false,
  );

/** Where a folder really is. */
type RealOf = (folder: string) => string;

/** Looks all of them up together: one whose disk does not answer in its time is taken as it is written. */
async function lookUp(folders: readonly string[]): Promise<RealOf> {
  const places = new Map(await Promise.all([...new Set(folders)].map(async (folder) => [folder, await realPlaceOf(folder)] as const)));
  return (folder) => places.get(folder) ?? path.resolve(folder);
}

/** The sessions by the worktree they run in: the deepest around their folder, as a worktree may be inside another. */
function sessionsByWorktree(list: readonly GitWorktree[], sessions: readonly RunningSession[], realOf: RealOf): Map<string, WorktreeItem['sessions']> {
  const byPath = new Map<string, WorktreeItem['sessions']>();
  const deepestFirst = list.map((item) => ({ path: item.path, real: realOf(item.path) })).sort((a, b) => b.real.length - a.real.length);
  for (const { id, title, folder } of sessions) {
    const real = realOf(folder);
    const home = deepestFirst.find((item) => isInside(real, item.real));
    if (home) byPath.set(home.path, [...(byPath.get(home.path) ?? []), { id, title }]);
  }
  return byPath;
}

/** One that is locked, broken or gone since the list was read is given too: only nobody knows how it is. */
async function statusOf(item: GitWorktree, within: Within): Promise<CheckoutStatus | null> {
  try {
    return await readCheckout(item.path, 'folders', within);
  } catch {
    return null;
  }
}

/** The worktrees of a repository, its own folder too; none when that is the only one, as there is nothing to show then. */
async function worktreesIn(dir: string, within: Within): Promise<GitWorktree[]> {
  const list = (await within(() => readWorktrees(dir))).filter(({ bare }) => !bare);
  return list.some(({ isMain }) => !isMain) ? list : [];
}

async function itemsOf(list: readonly GitWorktree[], inUse: ReadonlyMap<string, WorktreeItem['sessions']>, within: Within): Promise<PartRead<WorktreeItem>> {
  const items = await mapLimit(list, AT_ONCE, async (item, index): Promise<WorktreeItem> => {
    const isMissing = !(await isThere(item.path));
    const status = isMissing || index >= LOOKED_AT ? null : await statusOf(item, within);
    return {
      path: item.path,
      name: path.basename(item.path),
      branch: item.branch || null,
      head: item.head,
      isMain: item.isMain === true,
      isLocked: item.locked,
      isMissing,
      isModified: status && status.changes.length > 0,
      upstream: status?.upstream ?? null,
      sessions: inUse.get(item.path) ?? [],
    };
  });
  return { items, total: items.length };
}

/** The folders of the project that are worktrees of the list: any change in one is seen, as in the first that was found. */
function attachedOf(list: readonly GitWorktree[], folders: readonly string[], realOf: RealOf): string[] {
  const paths = new Set(list.map((item) => realOf(item.path)));
  return folders.filter((folder) => paths.has(realOf(folder)));
}

export const worktreesReader = ({ running }: { running: () => RunningSession[] }): SourceReader<WorktreesSource, 'heavy'> => ({
  kind: 'heavy',
  maxAge: WORKTREES_MS,
  events: ['session-detected', 'session-forked', 'process-exited'],
  watches: 'files',
  read: ({ folders }, tools) =>
    readParts<WorktreeItem>(tools, {
      none: NO_REPOSITORIES,
      services: {
        git: {
          signIn: '',
          async read({ path: dir }, _ask, within) {
            const list = await worktreesIn(dir, within);
            if (!list.length) return { items: [], total: 0 };
            const sessions = running();
            const realOf = await within(() => lookUp([...list.map((item) => item.path), ...sessions.map(({ folder }) => folder), ...folders]));
            const read = await itemsOf(list, sessionsByWorktree(list, sessions, realOf), within);
            for (const folder of attachedOf(list, folders, realOf)) await within(() => tools.watch('git', folder));
            return read;
          },
        },
      },
    }),
});

/**
 * The worktrees whose branch brings nothing to the default one: its commits are there, or what they change is. A branch
 * without a commit of its own is work about to start, and one that is locked was put aside on purpose.
 */
async function mergedOf(dir: string, within: Within): Promise<PartRead<MergedItem>> {
  const list = await within(() => readWorktrees(dir));
  const { path: mainPath } = present(list[0], 'main worktree');
  const base = await within(() => defaultBranch(mainPath));
  const others = list.filter(({ isMain, branch, locked, prunable }) => !isMain && branch && !locked && !prunable);
  if (!base || !others.length) return { items: [], total: 0 };
  const inHistory = new Set(await within(() => mergedBranches(mainPath, base)));
  const baseName = await within(() => localNameOf(mainPath, base));
  const tip = await within(() => run(['rev-parse', '--verify', `${base}^{commit}`], mainPath));
  const found = await within(() =>
    withScratchObjects(mainPath, (env) => {
      const isMerged = async (item: GitWorktree): Promise<boolean> => (inHistory.has(item.branch) ? !(await within(() => isFresh(mainPath, item, tip))) : within(() => isContentIn(mainPath, base, item.head, env)));
      return mapLimit(
        others.filter(({ branch }) => branch !== baseName),
        AT_ONCE,
        async (item) => ((await isMerged(item)) ? [item] : []),
      );
    }),
  );
  const items = found.flat().map(({ path: folder, branch, head }) => ({ path: folder, branch, head, base, repository: mainPath }));
  return { items, total: items.length };
}

export const mergedReader: SourceReader<MergedSource, 'heavy'> = {
  kind: 'heavy',
  maxAge: MERGED_MS,
  events: [],
  read: (_project, tools) =>
    readParts<MergedItem>(tools, {
      none: NO_REPOSITORIES,
      services: { git: { signIn: '', read: ({ path: dir }, _ask, within) => mergedOf(dir, within) } },
    }),
};

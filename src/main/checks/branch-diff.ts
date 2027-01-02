// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch has more than its base, to read in the Changes: the files, and the diff of one. The base is told by the
// branches this computer has: nothing is fetched. A window names a folder attached to its project, and a file in it.
import type { BranchChanges, BranchFile } from '../../common/ipc/branch-diff-api';
import type { GitChange, GitDiffAnswer } from '../../common/ipc/git-changes-answers';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import { branchBaseOf, changesOf, fileDiffOf, untrackedOf, type FileChange } from '../agents/quality/git';
import { MAX_DIFF_LENGTH, safeRelativePath } from '../git-common';
import type { IpcMainLike } from '../ipc/handler-types';
import type { RunGit } from '../merge-queue/worktree-git';
import { NO_BASE } from './branch-read';

export interface BranchDiffDeps {
  git: RunGit;
  /** The folder a window asked about; throws when it is not attached to the project. */
  folderOf: (projectId: string, repo: string) => string;
}

/** How many files are listed: a window cannot show more rows than these at once. */
const MOST_FILES = 2000;
const COMMIT = /^[0-9a-f]{40,64}$/;
const STATUSES: Readonly<Record<string, string>> = { A: 'added', D: 'deleted', R: 'renamed' };

const invalid = (): Error => new Error('This is not a valid request.');

function textOf(value: unknown): string {
  if (typeof value !== 'string' || !value) throw invalid();
  return value;
}

/** As the Changes list a file that is not staged. */
function changeOf({ status, path, from }: FileChange, isUntracked: boolean): GitChange {
  const letter = isUntracked ? '?' : status.charAt(0);
  return { path, status: isUntracked ? 'untracked' : (STATUSES[letter] ?? 'modified'), indexStatus: isUntracked ? '?' : ' ', worktreeStatus: letter, ...(from !== undefined && { oldPath: from }) };
}

async function changes({ git }: BranchDiffDeps, folder: string): Promise<BranchChanges> {
  const base = await branchBaseOf(git, folder);
  if (!base) throw new Error(NO_BASE);
  // One taken out of git that is still there is named twice: as deleted, which the branch does, and as new.
  const files = new Map<string, FileChange>();
  for (const one of await changesOf(git, folder, base.commit)) if (!files.has(one.path)) files.set(one.path, one);
  const untracked = new Set(await untrackedOf(git, folder));
  const listed = [...files.values()].slice(0, MOST_FILES);
  return { base, changes: listed.map((one) => changeOf(one, one.status === 'A' && untracked.has(one.path))), left: files.size - listed.length };
}

/** A file a window asked about, by the names it has in the repository. */
function fileOf(folder: string, value: unknown): BranchFile {
  const { base, path, from } = fieldsOf(value);
  const commit = textOf(base);
  if (!COMMIT.test(commit)) throw invalid();
  const inside = (name: unknown): string => safeRelativePath(folder, textOf(name)).relative;
  return { base: commit, path: inside(path), ...(from !== undefined && { from: inside(from) }) };
}

async function diff({ git }: BranchDiffDeps, folder: string, value: unknown): Promise<GitDiffAnswer> {
  const { base, ...file } = fileOf(folder, value);
  const whole = await fileDiffOf(git, folder, base, file);
  const truncated = whole.length > MAX_DIFF_LENGTH;
  return { ok: true, diff: truncated ? `${whole.slice(0, MAX_DIFF_LENGTH)}\n\n… diff truncated by Axiboard …\n` : whole, truncated };
}

export function registerBranchDiff(ipcMain: Pick<IpcMainLike, 'handle'>, deps: BranchDiffDeps): void {
  const handle = (channel: string, run: (folder: string, asked: unknown) => Promise<unknown>): void => {
    ipcMain.handle(channel, async (_event: unknown, projectId: unknown, repo: unknown, asked: unknown) => {
      try {
        return await run(deps.folderOf(textOf(projectId), textOf(repo)), asked);
      } catch (err) {
        return { error: messageOf(err) };
      }
    });
  };
  handle('get-branch-changes', (folder) => changes(deps, folder));
  handle('get-branch-diff', (folder, file) => diff(deps, folder, file));
}

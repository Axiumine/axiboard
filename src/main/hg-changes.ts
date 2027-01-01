// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-changes.ts — what the Changes list does to the files of a Mercurial repository, as git.ts does for Git's:
// choose them for the next commit (Mercurial's stand-in for staging), discard their changes, ignore them.

import fs from 'fs';
import path from 'path';
import { readHg, runHg } from './hg-exec';
import { hgChoose, hgStatus } from './hg-status';
import { pathsOf, repoPaths, rootOf, withPatterns, workingDir } from './hg-repo';
import type { PorcelainChange } from './git-parse';
import type { discardFiles as gitDiscardFiles, ignorePaths as gitIgnorePaths, stageLines as gitStageLines } from './git';
import * as ChangeActions from '../../shared/src/git-change-actions';
import { codeOf, messageOf } from '../common/unknown-values';

const NO_TRASH = 'Untracked files cannot be moved to the Trash here';
const MERGING = 'A merge is in progress: Mercurial cannot discard single files without losing what was merged. ' + 'Commit or abort the merge first.';

const covers = (folder: string, file: string): boolean => file === folder || file.startsWith(`${folder}/`);

/** The changes at or under the paths: a file, a folder, or the old name of a rename. */
function under(changes: readonly PorcelainChange[], paths: readonly string[]): PorcelainChange[] {
  return changes.filter((change) => pathsOf(change).some((file) => paths.some((wanted) => covers(wanted, file))));
}

/** Choosing a file in conflict says it is resolved, as `git add` does. */
async function markResolved(root: string, changes: readonly PorcelainChange[]): Promise<void> {
  const conflicted = changes.filter((change) => change.status === 'conflicted').map((change) => change.path);
  if (!conflicted.length) return;
  await withPatterns(conflicted, (pattern) => runHg(['resolve', '--mark', '--', pattern], root));
}

/** Choose whole files for the next commit, or take them out of it; `paths` null for every change. */
async function stageFiles(dir: string, paths: string[] | null, stage: boolean): Promise<void> {
  const root = rootOf(dir);
  const wanted = paths === null ? null : repoPaths(root, paths, 'No files to stage');
  const changes = await hgStatus(root);
  const picked = wanted === null ? changes : under(changes, wanted);
  if (stage) {
    if (wanted && !picked.length) throw new Error('File is not currently changed');
    await markResolved(root, picked);
  }
  hgChoose(
    root,
    picked.map((change) => change.path),
    stage,
  );
}

/** Mercurial commits whole files: there is nothing to write some lines of one to. */
const stageLines: (...args: Parameters<typeof gitStageLines>) => Promise<never> = () => Promise.reject(new Error('Mercurial commits whole files: lines cannot be picked. Stage or unstage the whole file.'));

// --- Discard ----------------------------------------------------------------

type Discarded = Awaited<ReturnType<typeof gitDiscardFiles>>;
type Trash = (abs: string) => unknown;

/** What a Discard reaches: the files not chosen and not in conflict (git-change-actions.ts). */
function discardReach(root: string, changes: PorcelainChange[], paths: string[] | null): PorcelainChange[] {
  if (paths === null) return ChangeActions.discardTargets(changes, null);
  const targets = repoPaths(root, paths, 'No files to discard').flatMap((wanted) => ChangeActions.discardTargets(changes, { path: wanted, dir: true }));
  return [...new Set(targets)];
}

/** The files Mercurial holds as removed that are still on disk: a revert would write over them. */
async function removedOnDisk(root: string, changes: readonly PorcelainChange[]): Promise<string[]> {
  const removed = changes.flatMap((change) => {
    if (change.status === 'renamed') return pathsOf(change).slice(0, -1);
    return change.status === 'deleted' ? [change.path] : [];
  });
  const found = await Promise.all(
    removed.map((relative) =>
      fs.promises.lstat(path.join(root, relative)).then(
        (stat) => (stat.isDirectory() ? null : relative),
        () => null,
      ),
    ),
  );
  return found.filter((relative) => relative !== null);
}

/** Remove the folders between `abs` and `root` that are now empty, nearest first. */
async function pruneEmptyFolders(abs: string, root: string): Promise<void> {
  let folder = path.dirname(abs);
  while (folder !== root) {
    try {
      await fs.promises.rmdir(folder);
    } catch {
      return;
    }
    folder = path.dirname(folder);
  }
}

/** Move files to the Trash, with the folders they leave empty; says which could not go. */
async function trashAll(root: string, files: readonly string[], trash: Trash | undefined): Promise<Discarded['failed']> {
  const failed: Discarded['failed'] = [];
  for (const relative of files) {
    const abs = path.join(root, relative);
    try {
      await trash?.(abs);
      await pruneEmptyFolders(abs, root);
    } catch (err) {
      failed.push({ path: relative, error: messageOf(err) });
    }
  }
  return failed;
}

/** Put tracked files back as the parent has them; a file added is forgotten and stays on disk. */
async function revert(root: string, changes: readonly PorcelainChange[]): Promise<void> {
  if (!changes.length) return;
  await withPatterns(changes.flatMap(pathsOf), (pattern) => runHg(['revert', '--no-backup', '--', pattern], root));
}

/**
 * Discard the changes of files and folders, `paths` null for every one, as git.ts discardFiles: a tracked file
 * goes back to the parent's version (`hg revert`), an untracked one goes to `trash`. Chosen files and conflicts
 * are left alone. A file removed from Mercurial but still on disk goes to the Trash before it is written over.
 */
async function discardFiles(dir: string, paths: string[] | null, { trash }: { trash?: Trash } = {}): Promise<Discarded> {
  const root = rootOf(dir);
  const targets = discardReach(root, await hgStatus(root), paths);
  if (!targets.length) throw new Error('There are no changes to discard here');
  const tracked = targets.filter((change) => change.status !== 'untracked');
  const untracked = targets.filter((change) => change.status === 'untracked').map((change) => change.path);
  if (tracked.length && (await workingDir(root)).merging) throw new Error(MERGING);
  const inTheWay = await removedOnDisk(root, tracked);
  if (typeof trash !== 'function' && (untracked.length || inTheWay.length)) throw new Error(NO_TRASH);
  const failed = await trashAll(root, [...inTheWay, ...untracked], trash);
  const stuck = new Set(failed.map((failure) => failure.path));
  const reverted = tracked.filter((change) => !pathsOf(change).some((file) => stuck.has(file)));
  await revert(root, reverted);
  const trashed = untracked.filter((file) => !stuck.has(file)).length;
  return { restored: reverted.length, trashed, failed, left: [] };
}

// --- .hgignore ---------------------------------------------------------------

/** A path as a .hgignore line: from the root, every character of the name read as itself. */
function ignoreLine(relative: string): string {
  if (/[\n\r]/.test(relative)) throw new Error('A name with a line break cannot be written in .hgignore');
  // `#` starts a comment, and the end of a line is trimmed.
  const literal = relative
    .replace(/[\\*?[\]{}]/g, '\\$&')
    .replaceAll('#', '\\#')
    .replace(/[ \t\v\f]$/, '[$&]');
  return `rootglob:${literal}`;
}

/** Stop tracking what Mercurial tracks under the paths, the files staying on disk; the removal is chosen. */
async function forget(root: string, paths: readonly string[]): Promise<number> {
  const listed = await withPatterns(paths, (pattern) => readHg(['files', '--print0', '--', pattern], root, { raw: true, allowExitCodes: [1] }));
  const tracked = listed
    .split('\0')
    .filter(Boolean)
    .map((file) => file.split(path.sep).join('/'));
  if (!tracked.length) return 0;
  await withPatterns(tracked, (pattern) => runHg(['forget', '--', pattern], root));
  hgChoose(root, tracked, true);
  return tracked.length;
}

/** Add the lines the file does not have yet, and give them. */
async function appendLines(file: string, wanted: readonly string[]): Promise<string[]> {
  let text = '';
  try {
    text = await fs.promises.readFile(file, 'utf8');
  } catch (err) {
    if (codeOf(err) !== 'ENOENT') throw err;
  }
  const present = new Set(text.split('\n').map((line) => line.replace(/\r$/, '')));
  const lines = [...new Set(wanted)].filter((line) => !present.has(line));
  if (lines.length) {
    const lead = text && !text.endsWith('\n') ? '\n' : '';
    // Added to, never written again: what the file holds stays byte for byte, UTF-8 or not.
    await fs.promises.appendFile(file, `${lead}${lines.join('\n')}\n`);
  }
  return lines;
}

/**
 * Add files and folders to the .hgignore at the root, one `rootglob:` line each, never twice. With `untrack`,
 * what Mercurial tracks under them is forgotten first. The status names every untracked file, so there is no
 * folder to ask about, as git.ts may have to.
 */
async function ignorePaths(dir: string, paths: string[], { untrack = false }: { untrack?: boolean } = {}): ReturnType<typeof gitIgnorePaths> {
  const root = rootOf(dir);
  const relatives = repoPaths(root, paths, 'No files to add to .hgignore');
  const wanted = relatives.map(ignoreLine);
  const untracked = untrack ? await forget(root, relatives) : 0;
  return { patterns: await appendLines(path.join(root, '.hgignore'), wanted), untracked };
}

export { stageFiles, stageLines, discardFiles, ignorePaths };

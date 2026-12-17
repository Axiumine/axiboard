// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A row that stands for a whole folder: a change whose path ends in "/". With
// more untracked files than the status list holds, Git names each new folder
// once (a repository inside the checkout always is). What such a row says, the
// note over a list made that way, and the question before such a folder goes
// into .gitignore.
import * as React from 'react';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import { gitDiffSideLabel, pathBasename } from './changes-model';
import type { GitChange, GitRepo, Side } from './changes-model';

export const isFolderEntry = (path: string): boolean => path.endsWith('/');

/** What a row's Stage button is about. */
export const entryNoun = (path: string): 'Folder' | 'File' => (isFolderEntry(path) ? 'Folder' : 'File');

/** Whether a file's row can offer Discard: with the short list a new folder shown as one entry is left as it is. */
export const canDiscardRow = (repo: GitRepo, path: string): boolean => !(repo.untrackedFolded && isFolderEntry(path));

/** Whether a Discard of `target` (null: all) would discard something: with the short list a new folder shown as one entry is left as it is. */
export const canDiscardTarget = (repo: GitRepo, target: ChangeActions.ChangeTarget | null): boolean => ChangeActions.discardTargets(repo.changes, target, repo.untrackedFolded).length > 0;

/** Whether a folder's row offers Discard on `side` (`can`: the computer can): only a short list can hold a folder that a Discard leaves, so only then are its changes read. */
export const canDiscardFolder = (repo: GitRepo, side: Side, can: boolean, target: ChangeActions.ChangeTarget): boolean => side === 'unstaged' && can && (!repo.untrackedFolded || canDiscardTarget(repo, target));

/** The diff pane of a folder's row: its header, and what the row is. */
export function FolderPane({ head }: Readonly<{ head: React.ReactNode }>): React.ReactElement {
  return <>{head}<div className="git-diff-empty">A folder, listed as one entry: there is no diff of it.</div></>;
}

/** The menu's entry for .gitignore: a row that stands for a whole folder says so, and with a short list a question follows. */
export function ignoreLabel(repo: GitRepo, path: string): string {
  if (!isFolderEntry(path)) return 'Add to .gitignore';
  return repo.untrackedFolded ? 'Add Folder to .gitignore…' : 'Add Folder to .gitignore';
}

export interface RowParts {
  /** The folder's bare name for a folder's row, else ''. */
  folder: string;
  name: string;
  /** What a tree's row shows. */
  shown: string;
  /** The muted text beside the name. */
  dir: string;
  /** The tooltip. */
  title: string;
}

/** What a row of the list says, `treeName` being the one a tree gives it. */
export function rowParts(change: GitChange, side: Side, treeName: string | undefined): RowParts {
  const base = treeName || pathBasename(change.path) || change.path;
  const bare = change.path.replace(/\/$/, '');
  const parent = bare.includes('/') ? bare.slice(0, bare.lastIndexOf('/')) : '';
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  const title = `${renamed}\n${gitDiffSideLabel(side, change)}`;
  if (!isFolderEntry(change.path)) return { folder: '', name: base, shown: treeName || change.path, dir: parent, title };
  return {
    folder: base,
    name: `${base}/`,
    shown: `${base}/`,
    dir: parent ? `${parent} · folder` : 'folder',
    title: `${title}\nA folder, shown as one entry: ignoring it ignores everything in it, now and later.`,
  };
}

export function FoldedNote({ repo }: Readonly<{ repo: GitRepo }>): React.ReactElement | null {
  if (!repo.untrackedFolded) return null;
  return <div className="git-alert git-folded-note">Too many untracked files to list them one by one: each untracked folder is shown as one entry.</div>;
}

/**
 * Run an ignore; when main answers that it would take whole folders, ask about
 * them and run it again with their paths. Declined is done: nothing was written.
 */
export async function ignoreAsking(
  ignore: (...folders: string[][]) => Promise<unknown>,
  agree: (question: ChangeActions.Question) => Promise<boolean>,
): Promise<unknown> {
  const first = (await ignore()) as { code?: string; folders?: ChangeActions.IgnoredFolder[] } | undefined;
  if (first?.code !== 'FOLDER' || !first.folders) return first;
  if (!(await agree(ChangeActions.ignoreFolderQuestion(first.folders)))) return { ok: true };
  return ignore(first.folders.map(folder => folder.path));
}

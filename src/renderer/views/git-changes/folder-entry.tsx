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
import type { GitActionAnswer } from '../../../common/ipc/git-changes-answers';

export const isFolderEntry = (path: string): boolean => path.endsWith('/');

/** What a row's Stage button is about. */
export const entryNoun = (path: string): 'Folder' | 'File' => (isFolderEntry(path) ? 'Folder' : 'File');

/** Whether a file's row can offer Discard: with the short list a new folder shown as one entry is left as it is. */
export const canDiscardRow = (repo: GitRepo, path: string): boolean => !(repo.untrackedFolded && isFolderEntry(path));

/** Whether a Discard of `target` (null: all) would discard something: with the short list a new folder shown as one entry is left as it is. */
export const canDiscardTarget = (repo: GitRepo, target: ChangeActions.ChangeTarget | null): boolean => ChangeActions.discardTargets(repo.changes, target, repo.untrackedFolded).length > 0;

/** discardableFolders() of a list of changes: the list is read once, not once per folder row of every render. */
const foldersOf = new WeakMap<GitChange[], ReadonlySet<string>>();

/**
 * The folders of a short list that hold something a Discard reaches: the folder of each change and every folder above
 * it. A row asks a lookup, not the list; null for a whole list, where every folder does.
 */
export function discardableFolders(repo: GitRepo): ReadonlySet<string> | null {
  if (!repo.untrackedFolded) return null;
  const known = foldersOf.get(repo.changes);
  if (known) return known;
  const folders = new Set<string>();
  for (const { path } of ChangeActions.discardTargets(repo.changes, null, true)) {
    for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1)) folders.add(path.slice(0, at));
  }
  foldersOf.set(repo.changes, folders);
  return folders;
}

/** Whether a folder's row (`target`, a folder) offers Discard on `side` (`can`: the computer can): in a short list only where a Discard would reach something. */
export function canDiscardFolder(repo: GitRepo, side: Side, can: boolean, target: ChangeActions.ChangeTarget): boolean {
  return side === 'unstaged' && can && (discardableFolders(repo)?.has(target.path) ?? true);
}

/** The diff pane of a folder's row: its header, and what the row is. */
export function FolderPane({ head }: Readonly<{ head: React.ReactNode }>): React.ReactElement {
  return (
    <>
      {head}
      <div className="git-diff-empty">A folder, listed as one entry: there is no diff of it.</div>
    </>
  );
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

/** What a change is of: a side of what is not committed, or the branch. */
export const sideLabel = (repo: GitRepo, side: Side, change: GitChange): string => (repo.base && change.status !== 'untracked' ? 'Branch' : gitDiffSideLabel(side, change));

/** What a row of the list says, `label` being what its change is of and `treeName` the name a tree gives it. */
export function rowParts(change: GitChange, label: string, treeName: string | undefined): RowParts {
  const base = treeName || pathBasename(change.path) || change.path;
  const bare = change.path.replace(/\/$/, '');
  const parent = bare.includes('/') ? bare.slice(0, bare.lastIndexOf('/')) : '';
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  const title = `${renamed}\n${label}`;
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
export async function ignoreAsking(ignore: (...folders: string[][]) => Promise<GitActionAnswer | null | undefined>, agree: (question: ChangeActions.Question) => Promise<boolean>): Promise<GitActionAnswer | null | undefined> {
  const first = await ignore();
  if (first?.code !== 'FOLDER' || !first.folders) return first;
  if (!(await agree(ChangeActions.ignoreFolderQuestion(first.folders)))) return { ok: true };
  return ignore(first.folders.map((folder) => folder.path));
}

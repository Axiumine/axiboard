// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-change-actions.js — what the Git tab's Changes list may do to a file or
// a folder beyond staging: discard its working-tree changes (an untracked
// file goes to the Trash), add it to .gitignore, or add it and stop tracking
// it. Which changes an action reaches, which actions a row offers, the line
// written to .gitignore, and the question asked before anything is lost. Also
// which changed files can be edited in place from the diff (canEdit).
//
// A change is one entry of git.js parsePorcelain(): { path, status, code,
// indexStatus, worktreeStatus }, paths relative to the repository's root.
// A target is { path, dir } for a file or a folder row, or null for every change.
//
// Its questions and its note name Git, or Mercurial when asked (`vcs`: its
// Changes list is the same one).
//
// Shared with the phone app (@axiboard/shared) and required by
// git.js in main: no DOM, no Node.
import { textOf } from './text-of';
import type { Vcs } from './vcs-id';

/** One entry of the desktop's parsePorcelain(), as get-project-git-info sends it. */
type PorcelainChange = { path: string; status: string; code?: string; indexStatus?: string; worktreeStatus?: string };
/** A file or folder row; null stands for every change. */
type ChangeTarget = { path: string; dir: boolean };
type Question = { title: string; detail: string; confirm: string };
/** How a question is worded: what the computer calls its Trash, and which version control it names (Git's by default). */
type Wording = { trash?: string; vcs?: Vcs };

const NAMES: Record<Vcs, { tool: string; ignore: string; restored: string }> = {
  git: { tool: 'Git', ignore: '.gitignore', restored: 'staged or committed' },
  hg: { tool: 'Mercurial', ignore: '.hgignore', restored: 'committed' },
};
// Git's for anything else, so a caller that passes on an argument of its own (map's index) is asked as before.
const namesOf = (vcs: unknown) => NAMES[vcs === 'hg' ? 'hg' : 'git'];

/** A path with / between its parts and none at its ends (cut by hand: a pattern anchored at the end takes quadratic time). */
function norm(p: string | null | undefined): string {
  const path = textOf(p || '').replace(/\\/g, '/');
  let start = 0;
  while (path[start] === '/') start++;
  let end = path.length;
  while (end > start && path[end - 1] === '/') end--;
  return path.slice(start, end);
}
const baseName = (p: string): string => norm(p).split('/').pop() || norm(p);
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Whether `path` is the target itself or, for a folder, inside it. */
function inTarget(path: string, target: ChangeTarget | null): boolean {
  if (!target) return true;
  const p = norm(path);
  const t = norm(target.path);
  if (p === t) return true;
  return target.dir ? p.startsWith(`${t}/`) : false;
}

const isConflicted = (change: PorcelainChange): boolean => change.status === 'conflicted';
const isUntracked = (change: PorcelainChange): boolean => change.status === 'untracked';

/** Changed in the working tree (an untracked file too), and not in conflict. */
function hasWorktreeChange(change: PorcelainChange): boolean {
  if (isConflicted(change)) return false;
  if (isUntracked(change)) return true;
  return !!change.worktreeStatus && change.worktreeStatus !== ' ';
}

/** The "Changes" side of `target` (null: all): what a Discard may reach. */
function discardReach<T extends PorcelainChange>(changes: T[] | null | undefined, target: ChangeTarget | null): T[] {
  return (changes || []).filter((change) => hasWorktreeChange(change) && inTarget(change.path, target));
}

/**
 * A new folder shown as one entry, its path ending in "/", in a list that is `folded`: its files are not named, and
 * some may be ones Git ignores, so a Discard does not take it whole.
 */
const isLeftFolder = (change: PorcelainChange, folded: boolean | undefined): boolean => !!folded && isUntracked(change) && change.path.endsWith('/');

/** The changes a Discard of `target` (null: all) reaches: the "Changes" side only, less the folders a `folded` list cannot name the files of. */
function discardTargets<T extends PorcelainChange>(changes: T[] | null | undefined, target: ChangeTarget | null, folded?: boolean): T[] {
  return discardReach(changes, target).filter((change) => !isLeftFolder(change, folded));
}

/** The folders a Discard of `target` leaves as they are, because the list is `folded`. */
function discardLeft<T extends PorcelainChange>(changes: T[] | null | undefined, target: ChangeTarget | null, folded?: boolean): T[] {
  return discardReach(changes, target).filter((change) => isLeftFolder(change, folded));
}

/** What a Discard says about the folders it leaves, in plain words. */
function leftNote(count: number): string {
  return count === 1 ? '1 folder with too many new files to list is left as it is.' : `${count} folders with too many new files to list are left as they are.`;
}

/**
 * What a row's menu offers besides staging. A file not tracked yet can be
 * ignored; a tracked one only ignored and taken out of Git together, since
 * .gitignore alone does nothing to it. A folder can always be ignored, and
 * also taken out of Git when it holds tracked files. Conflicts get neither.
 */
function ignoreOptions(changes: PorcelainChange[] | null | undefined, target: ChangeTarget | null): { ignore: boolean; untrack: boolean } {
  const none = { ignore: false, untrack: false };
  if (!target || norm(target.path) === '.gitignore') return none;
  const inside = (changes || []).filter((change) => inTarget(change.path, target) && !isConflicted(change));
  if (!inside.length) return none;
  if (!target.dir) {
    const untracked = inside.some(isUntracked);
    return { ignore: untracked, untrack: !untracked };
  }
  return { ignore: true, untrack: inside.some((change) => !isUntracked(change)) };
}

/** gitignore's own pattern characters, and a trailing space it would trim. */
function escapeSegment(segment: string): string {
  return segment.replace(/[\\*?[]/g, (ch) => `\\${ch}`).replace(/ $/, '\\ ');
}

/**
 * The .gitignore line for a path relative to the repository's root: anchored
 * with a leading "/" (so it matches that path only, and "#" or "!" at its
 * start are plain characters), and with a trailing "/" for a folder.
 */
function ignorePattern(path: string, isDir: boolean): string {
  const parts = norm(path).split('/').filter(Boolean);
  const last = parts.length - 1;
  const line = parts.map((part, i) => (i === last ? escapeSegment(part) : part.replace(/[\\*?[]/g, (ch) => `\\${ch}`))).join('/');
  return `/${line}${isDir ? '/' : ''}`;
}

/** What a Discard's question is worded with: the version control, the Trash and what is said of the folders left. */
type Told = { tool: string; restored: string; trash: string; note: string[] };

/** The question of a Discard of one file, `fresh` when it is not tracked yet. */
function oneFileQuestion(path: string, fresh: boolean, { tool, restored, trash, note }: Told): Question {
  const file = baseName(path);
  if (fresh) {
    return {
      title: `Move “${file}” to the ${trash}?`,
      detail: [`It is not tracked by ${tool}, so discarding it moves it to the ${trash}.`, ...note].join(' '),
      confirm: `Move to ${trash}`,
    };
  }
  return {
    title: `Discard the changes in “${file}”?`,
    detail: [`It goes back to its last ${restored} version. This cannot be undone.`, ...note].join(' '),
    confirm: 'Discard Changes',
  };
}

/** The question of a Discard of `count` files, `fresh` of them not tracked yet. */
function manyFilesQuestion(count: number, fresh: number, name: string | null | undefined, { restored, trash, note }: Told): Question {
  const tracked = count - fresh;
  const parts: string[] = [];
  if (tracked) parts.push(`${plural(tracked, 'file')} ${tracked === 1 ? 'goes' : 'go'} back to the last ${restored} version; this cannot be undone.`);
  if (fresh) parts.push(`${plural(fresh, 'untracked file')} ${fresh === 1 ? 'goes' : 'go'} to the ${trash}.`);
  const where = name ? ` in “${name}”` : '';
  return {
    title: `Discard the changes in ${plural(count, 'file')}${where}?`,
    detail: [...parts, ...note].join(' '),
    confirm: `Discard ${plural(count, 'File')}`,
  };
}

/**
 * The question before a Discard: `targets` from discardTargets(), `name` the
 * folder's name for a folder row (none for one file or for everything), `left`
 * how many folders (discardLeft()) it leaves as they are.
 */
function discardQuestion(targets: PorcelainChange[] | null | undefined, name?: string | null, { trash = 'Trash', left = 0, vcs = 'git' }: Wording & { left?: number } = {}): Question {
  const { tool, restored } = namesOf(vcs);
  const list = targets || [];
  const fresh = list.filter(isUntracked).length;
  const only = list.length === 1 && !name ? list[0] : undefined;
  const told: Told = { tool, restored, trash, note: left ? [leftNote(left)] : [] };
  return only ? oneFileQuestion(only.path, fresh > 0, told) : manyFilesQuestion(list.length, fresh, name, told);
}

/** What a Discard of `target` (null: all) does and asks, as the desktop's window and the phone run it. */
type DiscardPlan = { paths: string[]; left: number; question: Question };

/**
 * The paths a Discard sends, the number of folders it leaves as they are, and the question to ask first; null when
 * it would discard nothing. `folded`: the list of changes is the short one (the folder-entry rule of discardTargets()).
 */
function discardPlan(changes: PorcelainChange[] | null | undefined, target: ChangeTarget | null, folded?: boolean, words: string | Wording = {}): DiscardPlan | null {
  const wording: Wording = typeof words === 'object' ? words : { trash: words };
  const targets = discardTargets(changes, target, folded);
  if (!targets.length) return null;
  const left = discardLeft(changes, target, folded).length;
  return {
    // The files the question counted, not whatever the folder holds by the time main runs.
    paths: targets.map((change) => change.path),
    left,
    question: discardQuestion(targets, target?.dir ? baseName(target.path) : null, { ...wording, left }),
  };
}

/** The question before Add to .gitignore and Remove from Git (.hgignore, Mercurial). */
function untrackQuestion(name: string, isDir: boolean, vcs: Vcs = 'git'): Question {
  const { tool, ignore } = namesOf(vcs);
  return {
    title: `Add “${name}” to ${ignore} and remove it from ${tool}?`,
    detail: isDir ? `The files in it stay on disk. ${tool} stops tracking them: the removal is staged and goes into your next commit.` : `The file stays on disk. ${tool} stops tracking it: the removal is staged and goes into your next commit.`,
    confirm: `Add and Remove from ${tool}`,
  };
}

/** A folder shown as one row, and how many files it holds (null: not known). */
type IgnoredFolder = { path: string; files: number | null };

const counted = (files: number | null): string => (files === null ? '' : ` (${plural(files, 'file')} now)`);
const quoted = (folder: IgnoredFolder): string => `“${folder.path}”`;

/** What ignoring these whole folders does, in words. */
function folderReach(folders: IgnoredFolder[]): string {
  const later = 'and every file put there later.';
  if (folders.length === 1) return folders.map((folder) => `${quoted(folder)} is a whole folder: ignoring it hides everything in it${counted(folder.files)} ${later}`).join('');
  return `${folders.map((folder) => quoted(folder) + counted(folder.files)).join(', ')} are whole folders: ignoring them hides everything in them ${later}`;
}

/** The question before whole folders go into .gitignore (the FOLDER answer of ignore-project-git-paths). */
function ignoreFolderQuestion(folders: IgnoredFolder[]): Question {
  const one = folders.length === 1;
  return {
    title: one ? `Ignore the whole folder ${folders.map(quoted).join('')}?` : `Ignore ${folders.length} whole folders?`,
    detail: folderReach(folders),
    confirm: one ? 'Ignore Folder' : 'Ignore Folders',
  };
}

/** The same as an error, for a phone that cannot ask. */
function ignoreFolderError(folders: IgnoredFolder[]): string {
  return `${folderReach(folders)} Nothing was added to .gitignore: update the app to confirm it, or do it in Axiboard on the computer.`;
}

/**
 * Whether the diff of `change` offers Edit: the file has to be on disk. A
 * folder and a deletion have nothing to edit; a file in conflict does, unless both sides
 * deleted it (in a conflict, D names a side, not the working tree).
 */
function canEdit(change: PorcelainChange | null | undefined): boolean {
  // A path ending in "/" is a row that stands for a whole folder.
  if (!change || /\/$/.test(change.path)) return false;
  if (isConflicted(change)) return change.code !== 'DD';
  if (change.worktreeStatus === 'D') return false;
  return !(change.indexStatus === 'D' && (!change.worktreeStatus || change.worktreeStatus === ' '));
}

/** What the editor of `change` compares its text with, in words, shown above it in edit mode. */
function editNote(change: PorcelainChange | null | undefined, vcs: Vcs = 'git'): string {
  if (change && isUntracked(change)) return 'Not tracked yet: all of it is new. Saved edits stay unstaged.';
  if (change && isConflicted(change)) return 'In conflict: marked is what you change from here. Saved edits stay unstaged.';
  return `Marked is what differs from the ${vcs === 'hg' ? 'last commit' : 'staged copy'}. Saved edits are left to stage.`;
}

export type { PorcelainChange, ChangeTarget, Question, IgnoredFolder, DiscardPlan };

export { discardTargets, discardLeft, discardPlan, leftNote, ignoreOptions, ignorePattern, discardQuestion, untrackQuestion, ignoreFolderQuestion, ignoreFolderError, inTarget, canEdit, editNote };

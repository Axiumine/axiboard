// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging as a Git client does it: the changed files split into Merge Changes, Staged Changes and Changes (as VS Code
// lists them), and in a diff the hunks and lines picked to stage or unstage.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { changedLineIndices, canPickLines, type ParsedDiff } from './git-diff-model';
import { isRecord } from './is-record';
import type { Change } from './remote/dto-git';

/** Which diff of a file: index → working tree ('unstaged', what Stage acts on) or HEAD → index ('staged', what Unstage acts on). */
type Side = 'unstaged' | 'staged';

type SectionKey = 'merge' | 'staged' | 'changes';

type Section = {
  key: SectionKey;
  title: string;
  /** The diff a row opens, none for a conflict (shown as git shows it). */
  side: Side | null;
  /** What a row's button and the section's button do: stage, or (in Staged Changes) unstage. */
  stage: boolean;
  changes: Change[];
};

/** The index and working tree letters of a change; an older computer sends only `staged`. */
function letters(change: Change): { index: string; worktree: string } {
  return {
    index: change.indexStatus ?? (change.staged ? 'M' : ' '),
    worktree: change.worktreeStatus ?? (change.staged ? ' ' : 'M'),
  };
}

const isConflicted = (change: Change): boolean => change.status === 'conflicted';

/** In the index: its index letter is neither blank nor `?` (and a conflict is not staged yet). */
function isStaged(change: Change): boolean {
  if (isConflicted(change)) return false;
  const { index } = letters(change);
  return index !== ' ' && index !== '?';
}

/** Changed in the working tree, or not tracked at all. */
function isUnstaged(change: Change): boolean {
  if (isConflicted(change)) return false;
  return letters(change).worktree !== ' ';
}

/**
 * The sections of the list, in VS Code's order: Merge Changes (conflicts), Staged Changes, Changes (untracked files
 * too). A file changed in the index and again in the working tree is in both of the last two. Empty ones are left out.
 */
function stagingSections(changes: readonly Change[]): Section[] {
  const sections: Section[] = [
    { key: 'merge', title: 'Merge Changes', side: null, stage: true, changes: changes.filter(isConflicted) },
    { key: 'staged', title: 'Staged Changes', side: 'staged', stage: false, changes: changes.filter(isStaged) },
    { key: 'changes', title: 'Changes', side: 'unstaged', stage: true, changes: changes.filter(isUnstaged) },
  ];
  return sections.filter((section) => section.changes.length);
}

/** The paths to stage. Unstaging a rename names both ends of it, or git would leave the deletion of the old name staged. */
function pathsToStage(changes: readonly Change[], stage: boolean): string[] {
  const paths: string[] = [];
  for (const change of changes) {
    paths.push(change.path);
    if (!stage && change.oldPath && /^[RC]$/.test(letters(change).index)) paths.push(change.oldPath);
  }
  return [...new Set(paths)];
}

/**
 * What a section's Stage All / Unstage All sends: null (every change) when there is no conflict to touch, otherwise
 * the section's own paths, so that Changes does not mark conflicts resolved and Staged does not reset them.
 */
function sectionPaths(section: Section, all: readonly Change[]): string[] | null {
  if (section.key !== 'merge' && !all.some(isConflicted)) return null;
  return pathsToStage(section.changes, section.stage);
}

/** A change's letter on a side: M, A, D, R, C, T, or U for an untracked file. */
function sideLetter(change: Change, side: Side | null): string {
  const { index, worktree } = letters(change);
  if (isConflicted(change)) return '!';
  const letter = side === 'staged' ? index : worktree;
  return letter === '?' ? 'U' : letter.trim() || '?';
}

/** The indices (lines of diff.split('\n')) of the lines picked to stage or unstage. */
type Picked = ReadonlySet<number>;

const NO_PICKS: Picked = new Set();

function toggleLine(picked: Picked, index: number): Picked {
  const next = new Set(picked);
  if (!next.delete(index)) next.add(index);
  return next;
}

type HunkPick = 'none' | 'some' | 'all';

/** How much of a hunk (by its position in `parsed.hunks`) is picked. */
function hunkPick(parsed: ParsedDiff, hunk: number, picked: Picked): HunkPick {
  const lines = changedLineIndices(parsed, hunk);
  const count = lines.filter((index) => picked.has(index)).length;
  if (count === 0) return 'none';
  return count === lines.length ? 'all' : 'some';
}

/** Pick all of a hunk's changed lines, or, when they all are, none of them. */
function toggleHunk(parsed: ParsedDiff, hunk: number, picked: Picked): Picked {
  const lines = changedLineIndices(parsed, hunk);
  const next = new Set(picked);
  const all = hunkPick(parsed, hunk, picked) === 'all';
  for (const index of lines) {
    if (all) next.delete(index);
    else next.add(index);
  }
  return next;
}

/** The changed lines from `a` to `b`, in either order, as lines of the diff: what Shift and a drag pick. */
function linesBetween(parsed: ParsedDiff, a: number, b: number): number[] {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return changedLineIndices(parsed).filter((index) => index >= low && index <= high);
}

/** `base` with `lines` picked, or dropped from it when `on` is false. */
function withLines(base: Picked, lines: readonly number[], on: boolean): Picked {
  const next = new Set(base);
  for (const index of lines) {
    if (on) next.add(index);
    else next.delete(index);
  }
  return next;
}

/** The picked lines in order, as stage-project-git-lines takes them. */
function pickedLines(parsed: ParsedDiff, picked: Picked): number[] {
  return changedLineIndices(parsed).filter((index) => picked.has(index));
}

type HunkLineKind = 'context' | 'add' | 'remove' | 'eof';

type DiffRow = { kind: 'meta'; key: string; text: string } | { kind: 'hunk'; key: string; /** Position in `parsed.hunks`. */ hunk: number; text: string } | { kind: 'line'; key: string; hunk: number; /** Index in diff.split('\n'). */ index: number; lineKind: HunkLineKind; text: string };

type Marks = { hunkAt: Map<number, number>; lineAt: Map<number, { hunk: number; kind: HunkLineKind }> };

function marksOf(parsed: ParsedDiff): Marks {
  const marks: Marks = { hunkAt: new Map(), lineAt: new Map() };
  parsed.hunks.forEach((hunk, position) => {
    marks.hunkAt.set(hunk.index, position);
    for (const line of hunk.lines) marks.lineAt.set(line.index, { hunk: position, kind: line.kind });
  });
  return marks;
}

function rowAt(marks: Marks, index: number, text: string): DiffRow {
  const hunk = marks.hunkAt.get(index);
  if (hunk !== undefined) return { kind: 'hunk', key: `h${index}`, hunk, text };
  const line = marks.lineAt.get(index);
  if (line) return { kind: 'line', key: `l${index}`, hunk: line.hunk, index, lineKind: line.kind, text };
  return { kind: 'meta', key: `m${index}`, text };
}

/** The diff's lines in order, each as what it is: a header line, a hunk's `@@` line or a line of a hunk. */
function diffRows(parsed: ParsedDiff): DiffRow[] {
  const marks = marksOf(parsed);
  const rows: DiffRow[] = [];
  parsed.lines.forEach((text, index) => {
    if (index === parsed.lines.length - 1 && text === '') return; // what follows the last newline
    rows.push(rowAt(marks, index, text));
  });
  return rows;
}

/** Why only the whole file can be staged, or null when hunks and lines can be. */
function wholeFileOnlyReason(parsed: ParsedDiff, truncated: boolean): string | null {
  if (truncated) return 'This diff is cut short, so only the whole file can be staged.';
  if (canPickLines(parsed)) return null;
  if (parsed.binary) return 'A binary file can only be staged whole.';
  if (parsed.combined) return 'A file in conflict can only be staged whole.';
  if (parsed.isRename) return 'A renamed file can only be staged whole.';
  if (parsed.hasModeChange) return 'A change of file mode can only be staged whole.';
  return 'Only the whole file can be staged.';
}

const stageVerb = (side: Side): string => (side === 'unstaged' ? 'Stage' : 'Unstage');

/** What a long press on a changed line of a diff offers. */
type LineMenuEntry = { key: 'selection'; label: string; hint: string; lines: number[] } | { key: 'hunk'; label: string; hint: string; lines: number[] } | { key: 'clear'; label: string };

type LineAsked = { picked: Picked; index: number; hunk: number; side: Side };

/**
 * The entries of the menu on line `index` (of hunk `hunk`): stage or unstage the selection (the picked lines, or that
 * line when none is picked), the line's hunk, and Clear selection when lines are picked.
 */
function lineMenu(parsed: ParsedDiff, { picked, index, hunk, side }: LineAsked): LineMenuEntry[] {
  const verb = stageVerb(side);
  const chosen = pickedLines(parsed, picked);
  const some = `${chosen.length} ${chosen.length === 1 ? 'line' : 'lines'}`;
  const entries: LineMenuEntry[] = [
    { key: 'selection', label: `${verb} selection`, hint: chosen.length ? some : 'this line', lines: chosen.length ? chosen : [index] },
    { key: 'hunk', label: `${verb} hunk`, hint: 'every changed line of this hunk', lines: changedLineIndices(parsed, hunk) },
  ];
  if (chosen.length) entries.push({ key: 'clear', label: 'Clear selection' });
  return entries;
}

/** "Stage 3 lines", "Unstage 1 line". */
function linesLabel(side: Side, count: number): string {
  return `${stageVerb(side)} ${count} ${count === 1 ? 'line' : 'lines'}`;
}

/** What an answer of stage-project-git-lines or -files means. `stale`: the file changed since the diff was read. */
type StageOutcome = { ok: true } | { ok: false; error: string; stale: boolean };

function stageOutcome(result: unknown): StageOutcome {
  const { ok, error, code } = isRecord(result) ? result : { ok: false, error: '', code: '' };
  if (ok === true && !error) return { ok: true };
  return { ok: false, error: typeof error === 'string' && error ? error : 'That did not work', stale: code === 'STALE' };
}

export type { Side, SectionKey, Section, Picked, HunkPick, DiffRow, LineMenuEntry, StageOutcome };

export { isConflicted, isStaged, isUnstaged, stagingSections, pathsToStage, sectionPaths, sideLetter, NO_PICKS, toggleLine, hunkPick, toggleHunk, linesBetween, withLines, pickedLines, diffRows, wholeFileOnlyReason, stageVerb, lineMenu, linesLabel, stageOutcome };

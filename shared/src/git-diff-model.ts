// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-diff-model.js — the diff of one file, as `git diff` prints it, read into
// hunks and lines; and a patch made of some of those lines, to stage or
// unstage part of a file the way a Git client does.
//
// Lines are named by their index in diff.split('\n'), so the Git tab (desktop
// and phone) and the main process, which builds and applies the patch, agree
// on what was picked without sending the patch itself.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';

type DiffLineKind = 'context' | 'add' | 'remove' | 'eof';

type DiffLine = {
  /** The line's index in diff.split('\n'). */
  index: number;
  kind: DiffLineKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
};

type DiffHunk = {
  /** Index of the hunk's `@@` line in diff.split('\n'). */
  index: number;
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  section: string;
  lines: DiffLine[];
};

type ParsedDiff = {
  lines: string[];
  /** Indices of the lines before and between hunks (file header lines). */
  header: number[];
  hunks: DiffHunk[];
  binary: boolean;
  files: number;
  isNew: boolean;
  isDeleted: boolean;
  isRename: boolean;
  hasModeChange: boolean;
  combined?: boolean;
};

// The two ranges of a hunk are each a start, or a start and a count.
const HUNK_RE = /^@@ -(\d+|\d+,\d+) \+(\d+|\d+,\d+) @@ ?(.*)$/;

/** Where the reading of a diff is: the hunk being read, the lines it still announces and the next line numbers. */
type Reading = { hunk: DiffHunk | null; oldLeft: number; newLeft: number; oldLine: number; newLine: number };

function expectsLines(at: Reading): boolean {
  return at.oldLeft > 0 || at.newLeft > 0;
}

/** Reads a line of the body of `hunk`; false when it is none, and the hunk is then read no further. */
function readHunkLine(at: Reading, hunk: DiffHunk, i: number, line: string): boolean {
  const c = line[0];
  // diff.suppressBlankEmpty prints an empty context line as nothing at all.
  if (c === ' ' || line === '') {
    hunk.lines.push({ index: i, kind: 'context', text: line.slice(1), oldLine: at.oldLine, newLine: at.newLine });
    at.oldLine += 1;
    at.newLine += 1;
    at.oldLeft -= 1;
    at.newLeft -= 1;
    return true;
  }
  if (c === '-' && at.oldLeft > 0) {
    hunk.lines.push({ index: i, kind: 'remove', text: line.slice(1), oldLine: at.oldLine, newLine: null });
    at.oldLine += 1;
    at.oldLeft -= 1;
    return true;
  }
  if (c === '+' && at.newLeft > 0) {
    hunk.lines.push({ index: i, kind: 'add', text: line.slice(1), oldLine: null, newLine: at.newLine });
    at.newLine += 1;
    at.newLeft -= 1;
    return true;
  }
  if (c === '\\') {
    hunk.lines.push({ index: i, kind: 'eof', text: line, oldLine: null, newLine: null });
    return true;
  }
  // A hunk shorter than its header says: stop reading it.
  at.oldLeft = 0;
  at.newLeft = 0;
  return false;
}

/** Reads a line that belongs to the hunk being read; false when there is none such. */
function readInHunk(at: Reading, i: number, line: string): boolean {
  const { hunk } = at;
  if (!hunk) return false;
  if (expectsLines(at) && readHunkLine(at, hunk, i, line)) return true;
  if (line[0] !== '\\') return false;
  // The note can follow the very last line of a hunk.
  hunk.lines.push({ index: i, kind: 'eof', text: line, oldLine: null, newLine: null });
  return true;
}

/** The start and the count of a range of a hunk's header: one line when it does not say. */
function rangeOf(range: string): { start: number; count: number } {
  const [start, count] = range.split(',');
  return { start: Number(start), count: count === undefined ? 1 : Number(count) };
}

/** Opens the hunk of the `@@` line `m` matched. */
function startHunk(at: Reading, m: RegExpExecArray, i: number, line: string): DiffHunk {
  const [, before = '', after = '', section = ''] = m;
  const { start: oldStart, count: oldCount } = rangeOf(before);
  const { start: newStart, count: newCount } = rangeOf(after);
  const hunk: DiffHunk = {
    index: i,
    header: line,
    oldStart,
    oldCount,
    newStart,
    newCount,
    section: section.trim(),
    lines: [],
  };
  at.hunk = hunk;
  at.oldLeft = oldCount;
  at.newLeft = newCount;
  at.oldLine = hunk.oldStart;
  at.newLine = hunk.newStart;
  return hunk;
}

/** What a header line says of the file's content and existence. */
function noteContent(parsed: ParsedDiff, line: string): void {
  if (/^Binary files |^GIT binary patch/.test(line)) parsed.binary = true;
  if (line.startsWith('new file mode ') || line === '--- /dev/null') parsed.isNew = true;
  if (line.startsWith('deleted file mode ') || line === '+++ /dev/null') parsed.isDeleted = true;
}

/** What a header line says of the files the diff covers, their names and modes. */
function noteFiles(parsed: ParsedDiff, line: string): void {
  if (line.startsWith('diff --git ') || line.startsWith('diff --cc ') || line.startsWith('diff --combined ')) parsed.files += 1;
  if (/^(rename|copy) (from|to) /.test(line) || line.startsWith('similarity index ')) parsed.isRename = true;
  if (line.startsWith('old mode ') || line.startsWith('new mode ')) parsed.hasModeChange = true;
  if (line.startsWith('diff --cc ') || line.startsWith('diff --combined ')) parsed.combined = true;
}

/**
 * { lines, header: [index], hunks: [{ index, header, oldStart, oldCount,
 * newStart, newCount, section, lines: [{ index, kind, text, oldLine,
 * newLine }] }], binary, files, isNew, isDeleted, isRename, hasModeChange }.
 * kind is 'context', 'add', 'remove' or 'eof' (the "\ No newline at end of
 * file" note, which belongs to the line before it).
 */
function parseUnifiedDiff(text: string): ParsedDiff {
  const lines = textOf(text || '').split('\n');
  const parsed: ParsedDiff = {
    lines,
    header: [],
    hunks: [],
    binary: false,
    files: 0,
    isNew: false,
    isDeleted: false,
    isRename: false,
    hasModeChange: false,
  };
  const at: Reading = { hunk: null, oldLeft: 0, newLeft: 0, oldLine: 0, newLine: 0 };
  for (const [i, line] of lines.entries()) {
    if (readInHunk(at, i, line)) continue;
    const m = HUNK_RE.exec(line);
    if (m) {
      parsed.hunks.push(startHunk(at, m, i, line));
      continue;
    }
    at.hunk = null;
    if (i === lines.length - 1 && line === '') continue;
    noteContent(parsed, line);
    noteFiles(parsed, line);
    parsed.header.push(i);
  }
  return parsed;
}

/** The hunk at the index, or none. */
function hunkAt(parsed: ParsedDiff, index: number): DiffHunk[] {
  const found: (DiffHunk | undefined)[] = [parsed.hunks[index]];
  return found.filter((hunk) => !!hunk);
}

/** The indices of the lines that can be picked: every added or removed line. */
function changedLineIndices(parsed: ParsedDiff, hunkIndex: number | null = null): number[] {
  const hunks = hunkIndex === null ? parsed.hunks : hunkAt(parsed, hunkIndex);
  const out: number[] = [];
  for (const hunk of hunks) {
    for (const line of hunk.lines) if (line.kind === 'add' || line.kind === 'remove') out.push(line.index);
  }
  return out;
}

/**
 * Whether lines (and hunks) of this diff can be staged on their own. A
 * binary file, a rename, a mode change or a merge conflict only goes as a
 * whole file.
 */
function canPickLines(parsed: ParsedDiff | null | undefined): boolean {
  return !!parsed && !parsed.binary && !parsed.combined && !parsed.isRename && !parsed.hasModeChange && parsed.files <= 1 && parsed.hunks.length > 0;
}

/**
 * Whether lines of this diff can be told apart for a comment: a rename or a
 * mode change too, as nothing is staged by it. A conflict numbers its lines by
 * three versions, and a submodule has a commit where a file has lines.
 */
function canCommentLines(parsed: ParsedDiff | null | undefined): boolean {
  return !!parsed && !parsed.binary && !parsed.combined && parsed.files <= 1 && parsed.hunks.length > 0 && !headerOf(parsed).some((line) => / 160000$/.test(line));
}

/** The lines before and between the hunks. */
function headerOf(parsed: ParsedDiff): string[] {
  const inHeader = new Set(parsed.header);
  return parsed.lines.filter((_line, index) => inHeader.has(index));
}

/** The lines before and between the hunks, but for `index …`, which does not hold for a part of the change. */
function headerTexts(parsed: ParsedDiff): string[] {
  return headerOf(parsed).filter((line) => !line.startsWith('index '));
}

type SidePaths = { minusPath: string | null; plusPath: string | null };

/** The `---` and `+++` lines of the header that name a file. */
function sidePaths(header: string[]): SidePaths {
  let plusPath: string | null = null;
  let minusPath: string | null = null;
  for (const line of header) {
    if (line.startsWith('--- ') && line !== '--- /dev/null') minusPath = line;
    if (line.startsWith('+++ ') && line !== '+++ /dev/null') plusPath = line;
  }
  return { minusPath, plusPath };
}

/** A header line of a change that neither creates nor deletes the file; null when it is left out. */
function asModification(line: string, { minusPath, plusPath }: SidePaths): string | null {
  if (line.startsWith('new file mode ') || line.startsWith('deleted file mode ')) return null;
  if (line === '+++ /dev/null' && minusPath) return minusPath.replace(/^--- ("?)a\//, '+++ $1b/');
  if (line === '--- /dev/null' && plusPath) return plusPath.replace(/^\+\+\+ ("?)b\//, '--- $1a/');
  return line;
}

/** The header of the patch: the diff's own, or with `toModification` one that changes the file and neither creates nor deletes it. */
function headerLines(parsed: ParsedDiff, toModification: boolean): string[] {
  const header = headerTexts(parsed);
  if (!toModification) return header;
  const paths = sidePaths(header);
  return header.flatMap((line) => asModification(line, paths) ?? []);
}

/**
 * A new file staged in part is still created with the picked lines; a
 * deleted file (or, in reverse, an added one) kept in part is changed, not
 * deleted, so its header says so.
 */
function keptAsModification(parsed: ParsedDiff, all: boolean, reverse: boolean): boolean {
  return !all && ((!reverse && parsed.isDeleted) || (reverse && parsed.isNew));
}

/** What a line of a hunk is in the patch, picked (`on`) or not; null when it is left out. */
function keptKind(kind: DiffLineKind, on: boolean, reverse: boolean): DiffLineKind | null {
  if (kind === 'add' && !on) return reverse ? 'context' : null;
  if (kind === 'remove' && !on) return reverse ? null : 'context';
  return kind;
}

type HunkCounts = { oldCount: number; newCount: number };

/** A line as one side of the patch has it; `note` is git's for a line with no line end, else ''. */
type PatchSide = { text: string; note: string };

/** A line of the patch: what it is on each side, and its place in the hunk. */
type PatchLine = { at: number; old: PatchSide | null; now: PatchSide | null };

/** The lines of the hunk the patch has, each as it was in the diff. */
function patchLines(hunk: DiffHunk, chosen: Set<number>, reverse: boolean): PatchLine[] {
  const out: PatchLine[] = [];
  for (const [at, line] of hunk.lines.entries()) {
    const kind = line.kind === 'eof' ? null : keptKind(line.kind, chosen.has(line.index), reverse);
    if (!kind) continue;
    const next = hunk.lines[at + 1];
    const side: PatchSide = { text: line.text, note: next?.kind === 'eof' ? next.text : '' };
    out.push({ at, old: kind === 'add' ? null : side, now: kind === 'remove' ? null : side });
  }
  return out;
}

/** Whether the line at `at`, given the end it lacked, gets CRLF: as the lines before it in its file, else as the others of the hunk. */
function endsInCr(lines: DiffLine[], at: number): boolean {
  const kind = lines[at]?.kind;
  const ended = (line: DiffLine, i: number): boolean => line.kind !== 'eof' && lines[i + 1]?.kind !== 'eof';
  const own = lines.slice(0, at).filter((line, i) => ended(line, i) && (line.kind === 'context' || line.kind === kind));
  const near = own.at(-1) ?? lines.find(ended);
  return near?.text.endsWith('\r') === true;
}

/**
 * Only the last line of a side may lack its line end. A line left out of the picked ones can be followed by others
 * there, and git would glue them to it: it gets the end the file's lines have.
 */
function endAllButLast(lines: PatchLine[], name: 'old' | 'now', source: DiffLine[]): void {
  for (const line of lines.filter((one) => one[name]).slice(0, -1)) {
    const side = line[name];
    if (!side?.note) continue;
    const cr = !side.text.endsWith('\r') && endsInCr(source, line.at);
    line[name] = { note: '', text: cr ? `${side.text}\r` : side.text };
  }
}

const noted = (mark: string, { text, note }: PatchSide): string[] => (note ? [mark + text, note] : [mark + text]);

/** A line of the patch as it is written: one that is the same on both sides is context, any other one line a side. */
function writtenLines({ old, now }: PatchLine): string[] {
  if (old && now && old.text === now.text && old.note === now.note) return noted(' ', old);
  return [...(old ? noted('-', old) : []), ...(now ? noted('+', now) : [])];
}

/** The lines a hunk has in the patch, and how many each side of them counts. */
function hunkBody(hunk: DiffHunk, chosen: Set<number>, reverse: boolean): HunkCounts & { body: string[] } {
  const lines = patchLines(hunk, chosen, reverse);
  endAllButLast(lines, 'old', hunk.lines);
  endAllButLast(lines, 'now', hunk.lines);
  return { body: lines.flatMap(writtenLines), oldCount: lines.filter((line) => line.old).length, newCount: lines.filter((line) => line.now).length };
}

/** The start of the side of `count` lines that is worked out from the other, of `kept` lines, which starts at `from`. */
function movedStart(from: number, count: number, kept: number, shift: number): number {
  if (count === 0) return from - 1 + shift;
  return (kept === 0 ? from + 1 : from) + shift;
}

/**
 * The line each side of a hunk of the patch starts at. One side keeps the
 * source's numbering: the old side applied forward, the new side (the index)
 * in reverse. An empty side names the line before it, as git writes it. (git
 * apply runs with --recount, so the counts are checked again; the starts tell
 * it where to look.) `delta` is new side minus old side, over the hunks
 * written so far.
 */
function hunkStarts(hunk: DiffHunk, { oldCount, newCount }: HunkCounts, reverse: boolean, delta: number): { oldStart: number; newStart: number } {
  let oldStart = hunk.oldStart;
  let newStart = hunk.newStart;
  if (reverse) oldStart = movedStart(newStart, oldCount, newCount, -delta);
  else newStart = movedStart(oldStart, newCount, oldCount, delta);
  return { oldStart: Math.max(0, oldStart), newStart: Math.max(0, newStart) };
}

/**
 * A patch with only the picked lines of `parsed`, or null when none is
 * picked. `reverse` is for a staged diff (HEAD → index) applied in reverse
 * to the index, which unstages the picked lines; otherwise the diff is the
 * unstaged one (index → working tree), applied to the index as it is.
 *
 * Applied forward, a line left out must not change the index: an added line
 * is dropped and a removed one becomes context. In reverse, the patch's new
 * side is what the index holds, so it is the other way round.
 */
function buildPartialPatch(parsed: ParsedDiff, picked: Iterable<number> | null | undefined, { reverse = false }: { reverse?: boolean } = {}): string | null {
  const chosen = new Set(picked || []);
  const changed = changedLineIndices(parsed);
  const any = changed.some((index) => chosen.has(index));
  if (!any) return null;
  const all = changed.every((index) => chosen.has(index));
  const out = headerLines(parsed, keptAsModification(parsed, all, reverse));
  let delta = 0;
  for (const hunk of parsed.hunks) {
    if (!hunk.lines.some((line) => (line.kind === 'add' || line.kind === 'remove') && chosen.has(line.index))) continue;
    const { body, oldCount, newCount } = hunkBody(hunk, chosen, reverse);
    const { oldStart, newStart } = hunkStarts(hunk, { oldCount, newCount }, reverse, delta);
    delta += newCount - oldCount;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${hunk.section ? ' ' + hunk.section : ''}`);
    out.push(...body);
  }
  return out.join('\n') + '\n';
}

export type { DiffLineKind, DiffLine, DiffHunk, ParsedDiff };

export { parseUnifiedDiff, changedLineIndices, canPickLines, canCommentLines, buildPartialPatch };

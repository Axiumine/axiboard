// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Discarding one hunk of a file's unstaged changes: its lines go back to the staged version in the working file. It is
// written through the engine's own save, which takes the file only while it is the one that was read.
import { editFile, editSave } from '@axiboard/shared/git-answers';
import type { DiffHunk, DiffLine } from '@axiboard/shared/git-diff-model';
import { basename } from 'node:path';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { attempt } from './failure';

const bare = (line: string): string => (line.endsWith('\r') ? line.slice(0, -1) : line);

/** Whether the staged version lacks its last newline: the note of it follows a removed or a context line. */
const oldEndsBare = (lines: readonly DiffLine[]): boolean => lines.some((line, at) => line.kind === 'eof' && lines[at - 1]?.kind !== 'add');

/** Whether git took the carriage returns out of the lines it shows (core.autocrlf, eol=crlf): the file has them there. */
function converted(lines: readonly string[], hunk: DiffHunk, from: number): boolean {
  const kept = hunk.lines.filter((line) => line.kind === 'context' || line.kind === 'add');
  return kept.some((line, at) => !line.text.endsWith('\r') && String(lines[from + at]).endsWith('\r'));
}

/** The lines the hunk's place had before it: the file's own where they did not change, else git's, which are put back. */
function before(lines: readonly string[], hunk: DiffHunk, from: number): string[] {
  const crlf = converted(lines, hunk, from);
  const old: string[] = [];
  let at = from;
  for (const [index, line] of hunk.lines.entries()) {
    if (line.kind === 'context') old.push(String(lines[at]));
    if (line.kind === 'context' || line.kind === 'add') at += 1;
    // The line the note of a missing newline follows has no end of its own.
    if (line.kind === 'remove') old.push(crlf && hunk.lines[index + 1]?.kind !== 'eof' ? `${bare(line.text)}\r` : line.text);
  }
  return old;
}

/** `content` without what `hunk` did to it; null when it does not hold the hunk's lines any more. */
export function withoutHunk(content: string, hunk: DiffHunk): string | null {
  const ended = content.endsWith('\n');
  const lines = content.split('\n');
  if (ended || content === '') lines.pop();
  const after = hunk.lines.filter((line) => line.kind === 'context' || line.kind === 'add').map((line) => bare(line.text));
  const from = hunk.newCount ? hunk.newStart - 1 : hunk.newStart;
  const there = lines.slice(from, from + after.length).map(bare);
  if (there.length !== after.length || there.some((line, at) => line !== after[at])) return null;
  const end = from + after.length;
  const out = [...lines.slice(0, from), ...before(lines, hunk, from), ...lines.slice(end)];
  // A hunk that reaches the end of the file says how the staged version ends.
  const newline = end === lines.length ? !oldEndsBare(hunk.lines) : ended;
  return out.join('\n') + (newline && out.length ? '\n' : '');
}

export interface HunkAsked {
  readonly id: string;
  readonly folder: string;
  readonly path: string;
  /** Names the diff the hunk was shown in. */
  readonly diffId: string;
  readonly hunk: DiffHunk;
}

const STALE = 'The file changed since its diff was shown. Look at it again.';
/** The engine reads and writes text as UTF-8: other bytes would come back changed, all over the file. */
const NOT_UTF8 = 'This file is not UTF-8 text: one hunk cannot be discarded without changing its other bytes.';

/** Reads the diff and the file again, and writes only when both still are what was asked about. */
async function takeBack(link: Link, { id, folder, path, diffId, hunk }: HunkAsked): Promise<void> {
  const shown = await link.request('get-project-git-diff', id, folder, path, 'unstaged');
  if (shown.diffId !== diffId) throw new Error(STALE);
  const file = editFile(await link.request('read-project-git-edit-file', id, folder, path));
  if (file.content.includes('\uFFFD')) throw new Error(NOT_UTF8);
  const content = withoutHunk(file.content, hunk);
  if (content === null) throw new Error(STALE);
  const saved = editSave(await link.request('save-project-git-edit-file', id, folder, path, content, file.version));
  if (!saved.ok) throw new Error(saved.error);
}

/** Asks, then discards. Answers whether the file was written. */
export async function discardHunk({ link, dialogs }: { readonly link: Link; readonly dialogs: Dialogs }, asked: HunkAsked): Promise<boolean> {
  const yes = await dialogs.confirm({
    title: `Discard this hunk of “${plainText(basename(asked.path))}”?`,
    text: `${plainText(asked.hunk.header)}\nIts lines go back to the staged version. This cannot be undone.`,
    yes: 'Discard Changes',
    danger: true,
  });
  return yes ? attempt(dialogs, 'Could not discard', () => takeBack(link, asked)) : false;
}

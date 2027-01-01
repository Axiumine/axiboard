// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timeline of a file or folder: the commits that changed it, newest first, and what one changed.
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { Timeline, TimelineEntry } from '@axiboard/shared/remote/dto-git';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { plainText } from '../../ui/plain-text';

export interface TimelineRow {
  readonly key: string;
  /** null for the changes not committed yet. */
  readonly entry: TimelineEntry | null;
  readonly subject: string;
  readonly meta: string;
}

export function timelineRows(data: Timeline, isFolder: boolean, now = Date.now()): TimelineRow[] {
  const rows: TimelineRow[] = data.uncommitted && !isFolder ? [{ key: 'working', entry: null, subject: 'Uncommitted changes', meta: 'Working tree' }] : [];
  for (const entry of data.entries) {
    rows.push({ key: entry.hash, entry, subject: entry.subject, meta: `${entry.authorName} · ${relativeTime(new Date(entry.date).toISOString(), now)} · ${entry.shortHash}` });
  }
  return rows;
}

export const timelineNote = (data: Timeline): string => (data.repoRoot ? 'No commits yet.' : 'Not in a Git repository, so there is no history to show.');

/** The commit of a row and the names the file had in it; all null for what is not committed. */
function namesOf(entry: TimelineEntry | null): [string | null, string | null, string | null] {
  return [entry?.hash ?? null, entry?.path ?? null, entry?.oldPath ?? null];
}

/** What a row changed in the file, as a unified diff; '' when its text did not change. */
export async function timelineDiff(link: Link, file: { root: string; path: string }, row: TimelineRow): Promise<string> {
  const change = await act(link, 'get-file-timeline-diff', file.root, file.path, ...namesOf(row.entry));
  const lines = lineDiff(change.oldContent ?? '', change.newContent ?? '');
  if (!lines.length) return '';
  const name = change.path ?? file.path;
  return [`--- a/${name}`, `+++ b/${name}`, ...lines.map((line) => line.text), ''].join('\n');
}

/** The text of the file as a commit left it, under the name it had then. */
export async function timelineVersion(link: Link, file: { root: string; path: string }, entry: TimelineEntry): Promise<string> {
  const answer = await link.computer('get-file-at-commit', file.root, file.path, entry.hash, entry.path);
  if (!answer?.ok) throw new Error(answer?.error ?? 'Could not read this version.');
  if (answer.content.includes('\0')) throw new Error('This version is not a text file.');
  return plainText(answer.content);
}

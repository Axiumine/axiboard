// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff of one file between two revisions: the computer sends the two versions. A renamed file's old one is read
// under its old name, as the desktop does, and what has no text to compare says what changed of it.
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import type { ReactNode } from 'react';
import type { Link } from '../../link/link';
import { DiffView, type DiffViewProps } from '../../ui/diff-view';
import { useLoaded } from '../../ui/hooks';
import { State } from '../../ui/state';
import { useDiffFileKeys } from '../files/diff-keys';

export interface Revisions {
  readonly id: string;
  readonly folder: string;
  readonly from: string;
  /** null is the working tree. */
  readonly to: string | null;
  readonly path: string;
  /** The name before a rename. */
  readonly oldPath?: string | null | undefined;
  /** What the list of files says of it: a new and a deleted file say so. */
  readonly status?: FileChange['status'] | undefined;
}

/** The two versions as the text `git diff` gives. */
export function unified(path: string, before: string, after: string): string {
  const lines = lineDiff(before, after);
  if (lines.some((line) => line.kind === 'meta')) return `--- a/${path}\n+++ b/${path}\n${lines.map((line) => line.text).join('\n')}\n`;
  return lines.length ? `--- a/${path}\n+++ b/${path}\n${lines.map((line) => line.text).join('\n')}\n` : '';
}

/** The engine's words for a working file that is no text (src/main/git-graph-working-file.ts). */
const NOT_TEXT = 'File type cannot be previewed';
const SAME = "Same text: only the file's mode, or a submodule's commit, changed.";

// The modes are made up: only the words "New file" and "Deleted file" are shown.
const STATUS_LINES: Partial<Record<FileChange['status'], string>> = { added: 'new file mode 100644', untracked: 'new file mode 100644', deleted: 'deleted file mode 100644' };

/** The lines before the hunks, as git writes them. */
function headerOf({ path, oldPath, status }: Revisions): string[] {
  const from = oldPath || path;
  const renamed = from === path ? [] : [`rename from ${from}`, `rename to ${path}`];
  const said = status ? STATUS_LINES[status] : undefined;
  return [`diff --git a/${from} b/${path}`, ...(said ? [said] : []), ...renamed];
}

interface Versions {
  readonly before: string;
  readonly after: string;
  /** Both were sent, as texts. */
  readonly both: boolean;
}

/** The old side: of a renamed file, what it had under its old name; else what was sent. */
async function oldSide(link: Link, { id, folder, from, path, oldPath }: Revisions, sent: string | undefined): Promise<string | undefined> {
  if (!oldPath || oldPath === path) return sent;
  const old = await link.request('get-git-graph-file-at-revision', id, folder, from, oldPath);
  return old.ok ? old.content : sent;
}

/** The two texts of the file, or null for one that is no text. */
async function versionsOf(link: Link, asked: Revisions): Promise<Versions | null> {
  const { id, folder, from, to, path } = asked;
  const answer = await link.request('get-git-graph-file-diff-between', id, folder, from, to, path);
  if (answer.error === NOT_TEXT) return null;
  if (answer.error) throw new Error(answer.error);
  const oldContent = await oldSide(link, asked, answer.oldContent);
  const before = oldContent ?? '';
  const after = answer.newContent ?? '';
  const binary = before.includes('\0') || after.includes('\0');
  return binary ? null : { before, after, both: typeof oldContent === 'string' && typeof answer.newContent === 'string' };
}

/** One file's diff, with its header: what `git diff` would have printed. */
export async function revisionDiff(link: Link, asked: Revisions): Promise<string> {
  const header = headerOf(asked);
  const versions = await versionsOf(link, asked);
  const { path } = asked;
  if (!versions) return [...header, `Binary files a/${asked.oldPath || path} and b/${path} differ`, ''].join('\n');
  const body = unified(path, versions.before, versions.after);
  if (body) return `${header.join('\n')}\n${body}`;
  // Nothing to compare: the header's words say what happened, else that only something beside the text did.
  if (header.length > 1) return `${header.join('\n')}\n`;
  return versions.both ? `${header.join('\n')}\n${SAME}\n` : '';
}

export function RevisionDiff({ asked, focused, onFile }: Readonly<{ asked: Revisions; focused: boolean; onFile?: DiffViewProps['onFile'] }>): ReactNode {
  const { id, folder, from, to, path } = asked;
  const loaded = useLoaded(`git-revisions:${id}\n${folder}\n${from}\n${to}\n${path}`, (link) => revisionDiff(link, asked));
  const keys = useDiffFileKeys({ folder, projectId: splitVcsId(id).projectId });
  return <State of={loaded}>{(diff) => <DiffView diff={diff} path={path} focused={focused} onFile={onFile} keys={keys} />}</State>;
}

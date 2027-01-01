// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a commit or a comparison as the rows of a list: a tree of folders, as the desktop opens them, or a flat
// list; with the marks of a code review.
import { statusLetter, treeRows } from '@axiboard/shared/git-tree';
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import type { ListRow } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import type { Tone } from '../../ui/tone';

export type FileRow =
  { readonly kind: 'folder'; readonly key: string; readonly folder: string; readonly depth: number; readonly name: string; readonly count: number; readonly collapsed: boolean } | { readonly kind: 'file'; readonly key: string; readonly depth: number; readonly name: string; readonly file: FileChange };

export interface TreeShape {
  readonly tree: boolean;
  readonly compact: boolean;
  /** The folders closed, by their path. */
  readonly closed: ReadonlySet<string>;
}

const renamed = (file: FileChange, name: string): string => (file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${name}` : name);

export function fileRows(files: readonly FileChange[], { tree, compact, closed }: TreeShape): FileRow[] {
  if (!tree) return files.map((file): FileRow => ({ kind: 'file', key: `file:${file.path}`, depth: 0, name: renamed(file, file.path), file }));
  return treeRows(files, { collapsed: closed, compact }).map((row): FileRow =>
    row.kind === 'folder' ? { kind: 'folder', key: `folder:${row.key}`, folder: row.key, depth: row.depth, name: row.name, count: row.count, collapsed: row.collapsed } : { kind: 'file', key: `file:${row.item.path}`, depth: row.depth, name: renamed(row.item, row.name), file: row.item },
  );
}

/** The files in the order the list has them, those of closed folders too: what f and shift+f step through. */
export const filesInOrder = (files: readonly FileChange[], shape: TreeShape): FileChange[] => fileRows(files, { ...shape, closed: new Set() }).flatMap((row) => (row.kind === 'file' ? [row.file] : []));

const TONES: Readonly<Record<FileChange['status'], Tone>> = { modified: 'warning', added: 'ok', untracked: 'ok', deleted: 'danger', renamed: 'accent', conflicted: 'danger' };

/** "+2 −1", each part only when it is not zero. */
export const statText = (file: Pick<FileChange, 'insertions' | 'deletions'>): string => [file.insertions ? `+${file.insertions}` : '', file.deletions ? `−${file.deletions}` : ''].filter(Boolean).join(' ');

export interface Marks {
  /** A code review is under way. */
  readonly active: boolean;
  readonly reviewed: ReadonlySet<string>;
  /** The file viewed last. */
  readonly last: string | null;
}

/** "• " before a file still to review, "◉" after the one viewed last. */
export function fileListRow(row: FileRow, marks: Marks): ListRow {
  const indent = row.depth * 2;
  if (row.kind === 'folder') return { title: `${row.collapsed ? '▸' : '▾'} ${plainText(row.name)}`, detail: String(row.count), indent };
  const { file } = row;
  const pending = marks.active && !marks.reviewed.has(file.path);
  const sign = pending ? '• ' : '';
  const eye = marks.last === file.path ? '◉' : '';
  return { title: sign + plainText(row.name), detail: [eye, statText(file)].filter(Boolean).join(' '), mark: statusLetter(file), tone: TONES[file.status], indent };
}

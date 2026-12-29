// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changed files as a tree of folders, and a unified diff line by line: what the Git screens list.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { Change } from './remote/dto-git';

type DiffLine = { kind: 'meta' | 'hunk' | 'add' | 'del' | 'context'; text: string };

function lineKind(text: string, inHunk: boolean): DiffLine['kind'] {
  if (text.startsWith('@@')) return 'hunk';
  if (!inHunk || text.startsWith('diff ') || text.startsWith('\\')) return 'meta';
  if (text.startsWith('+')) return 'add';
  return text.startsWith('-') ? 'del' : 'context';
}

/** A unified diff, line by line, with what each line is. */
function diffLines(diff: string): DiffLine[] {
  if (!diff) return [];
  let inHunk = false;
  return diff
    .replace(/\n$/, '')
    .split('\n')
    .map((text) => {
      if (text.startsWith('@@')) inHunk = true;
      else if (text.startsWith('diff ')) inHunk = false;
      return { kind: lineKind(text, inHunk), text };
    });
}

type TreeRow<T> = { kind: 'folder'; key: string; depth: number; name: string; count: number; collapsed: boolean } | { kind: 'file'; key: string; depth: number; name: string; item: T };

type TreeNode<T> = { folders: Map<string, TreeNode<T>>; files: T[] };
type TreeOptions = { collapsed?: ReadonlySet<string>; compact?: boolean };

const byName = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });

/** A path ending in "/" is a folder listed as one entry: its row has no diff. */
function isFolderEntry(path: string | undefined): boolean {
  return !!path?.endsWith('/');
}

function fileCount<T>(node: TreeNode<T>): number {
  let count = node.files.length;
  for (const child of node.folders.values()) count += fileCount(child);
  return count;
}

function folderOf<T>(node: TreeNode<T>, name: string): TreeNode<T> {
  const found = node.folders.get(name);
  if (found) return found;
  const made: TreeNode<T> = { folders: new Map(), files: [] };
  node.folders.set(name, made);
  return made;
}

function treeOf<T extends { path: string }>(items: readonly T[]): TreeNode<T> {
  const root: TreeNode<T> = { folders: new Map(), files: [] };
  for (const item of items) {
    let node = root;
    for (const part of item.path.split('/').filter(Boolean).slice(0, -1)) node = folderOf(node, part);
    node.files.push(item);
  }
  return root;
}

/** A folder and the folders under it that share its row, when each holds just the next one. */
function chainOf<T>(first: string, start: TreeNode<T>, compact: boolean): { names: string[]; end: TreeNode<T> } {
  const names = [first];
  let end = start;
  while (compact && !end.files.length && end.folders.size === 1) {
    for (const [name, next] of end.folders) {
      names.push(name);
      end = next;
    }
  }
  return { names, end };
}

function fileRow<T extends { path: string }>(item: T, depth: number): TreeRow<T> {
  // A folder's row keeps its slash in its name.
  const last = item.path.split('/').filter(Boolean).pop() || item.path;
  return { kind: 'file', key: item.path, depth, name: isFolderEntry(item.path) ? `${last}/` : last, item };
}

type Walk<T> = { rows: TreeRow<T>[]; options: TreeOptions };

function visit<T extends { path: string }>(walk: Walk<T>, node: TreeNode<T>, depth: number, prefix: string): void {
  for (const [first, start] of [...node.folders].sort(([a], [b]) => byName(a, b))) {
    const { names, end } = chainOf(first, start, !!walk.options.compact);
    const key = `${prefix}${names.join('/')}`;
    const collapsed = !!walk.options.collapsed?.has(key);
    walk.rows.push({ kind: 'folder', key, depth, name: names.join(' / '), count: fileCount(end), collapsed });
    if (!collapsed) visit(walk, end, depth + 1, `${key}/`);
  }
  for (const item of [...node.files].sort((a, b) => byName(a.path, b.path))) walk.rows.push(fileRow(item, depth));
}

/**
 * Paths as a tree, as the desktop shows them: each folder with how many files it holds, then what is inside it,
 * folders before files. A collapsed folder keeps only its own row. With `compact`, a folder whose only child is a
 * folder shares its row ("src / lib").
 */
function treeRows<T extends { path: string }>(items: readonly T[], options: TreeOptions = {}): TreeRow<T>[] {
  const walk: Walk<T> = { rows: [], options };
  visit(walk, treeOf(items), 0, '');
  return walk.rows;
}

const STATUS_LETTERS: Readonly<Record<Change['status'], string>> = { modified: 'M', added: 'A', deleted: 'D', renamed: 'R', untracked: 'U', conflicted: '!' };

function statusLetter(change: Pick<Change, 'status'>): string {
  return STATUS_LETTERS[change.status] || '?';
}

export type { DiffLine, TreeRow };

export { diffLines, treeRows, isFolderEntry, statusLetter };

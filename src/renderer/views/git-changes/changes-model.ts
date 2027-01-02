// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's data and the pure helpers of project-git-view.js: the
// shape of the shared per-project state (legacy gitTabState), the lists by
// side, the selection, and the compact folder tree.
import type { EditorView } from '@codemirror/view';
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import type { GitChange, GitRepo } from '../../../common/ipc/git-changes-answers';
import { splitVcsId } from '../../../../shared/src/vcs-id';
import { present } from '../../../common/present';
import { textOr } from '../../../common/unknown-values';

export type { GitChange, GitRepo };

export interface DiffEntry {
  diff?: string;
  truncated?: boolean;
  diffId?: string | null;
  parsed?: ParsedDiff | null;
  error?: string;
  /** Read before the repository was last read. */
  stale?: boolean;
}

/** A file in edit mode (project-git-view.js gitStartEdit); the editor itself stays legacy. */
export interface GitEditSession {
  host: HTMLElement;
  view: EditorView;
  version: unknown;
  saved: string;
  busy: boolean;
  filePath: string;
  kept: string | null;
  draftTimer: ReturnType<typeof setTimeout> | null;
}
export type EditSession = GitEditSession;

/** The per-project state project-git-view.js keeps (gitTabState), shared with the other Git views. */
export interface GitTabState {
  workspaceView: string;
  repositories: GitRepo[] | null;
  selectedRepo: string | null;
  selectedFiles: Map<string, string>;
  selectionHint: Map<string, { side: string; path: string; index: number }>;
  diffs: Map<string, DiffEntry>;
  picked: Map<string, { diffId: string | null | undefined; lines: Set<number> }>;
  editors: Map<string, EditSession>;
  busy: boolean;
  collapsedFolders: Map<string, Set<string>>;
  request: number;
  error: string;
  pickAnchor?: { key: string; index: number };
}

export type Side = 'merge' | 'staged' | 'unstaged';
export interface Item {
  side: Side;
  change: GitChange;
}

export const GIT_SIDES: { side: Side; label: string }[] = [
  { side: 'merge', label: 'Merge Changes' },
  { side: 'staged', label: 'Staged Changes' },
  { side: 'unstaged', label: 'Changes' },
];

export function newTabState(): GitTabState {
  return {
    workspaceView: 'history',
    repositories: null,
    selectedRepo: null,
    selectedFiles: new Map(),
    selectionHint: new Map(),
    diffs: new Map(),
    picked: new Map(),
    editors: new Map(),
    busy: false,
    collapsedFolders: new Map(),
    request: 0,
    error: '',
  };
}

export function pathBasename(p: string | null | undefined): string {
  const parts = (p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p || '';
}

/** What a repository's tab says: its label ("project" for the project folder), else its folder's name. */
export function gitRepoName(repo: { path: string; label?: unknown }): string {
  return (typeof repo.label === 'string' && repo.label) || pathBasename(repo.path) || repo.path;
}

export function gitSyncText(repo: GitRepo): string {
  if (repo.ahead === null || repo.behind === null) return 'No upstream';
  if (!repo.ahead && !repo.behind) return 'Up to date';
  const parts: string[] = [];
  if (repo.ahead) parts.push(`${repo.ahead} ahead`);
  if (repo.behind) parts.push(`${repo.behind} behind`);
  return parts.join(' · ');
}

export function gitChangeCode(change: GitChange): string {
  const codes: Record<string, string> = { conflicted: '!', untracked: '?', added: 'A', deleted: 'D', renamed: 'R', modified: 'M' };
  return codes[change.status] || 'M';
}

/** Whether the index holds a change of the file. */
function isStaged(change: GitChange): boolean {
  return !!change.indexStatus && change.indexStatus !== ' ' && change.indexStatus !== '?';
}

/** Whether the working tree holds one; a change without the two letters (an old main process) is listed here unless it is staged. */
function isUnstaged(change: GitChange): boolean {
  if (change.status === 'untracked') return true;
  if (change.worktreeStatus) return change.worktreeStatus !== ' ';
  return !change.indexStatus;
}

/** { merge, staged, unstaged }: a file staged and changed again is in both of the last two. */
export function gitSideLists(changes: GitChange[]): Record<Side, GitChange[]> {
  const lists: Record<Side, GitChange[]> = { merge: [], staged: [], unstaged: [] };
  for (const change of changes) {
    if (change.status === 'conflicted') {
      lists.merge.push(change);
      continue;
    }
    if (isStaged(change)) lists.staged.push(change);
    if (isUnstaged(change)) lists.unstaged.push(change);
  }
  return lists;
}

/** The letter a side shows for a file: its index letter when staged, its working-tree letter otherwise. */
export function gitSideCode(change: GitChange, side: Side): string {
  if (side === 'merge' || change.status === 'conflicted') return '!';
  if (change.status === 'untracked') return 'U';
  const letter = side === 'staged' ? change.indexStatus : change.worktreeStatus;
  return letter && ['M', 'A', 'D', 'R', 'C', 'T'].includes(letter) ? letter : gitChangeCode(change);
}

export function gitCodeClass(code: string): string {
  const classes: Record<string, string> = { A: 'added', U: 'untracked', D: 'deleted', R: 'renamed', C: 'renamed', '!': 'conflicted' };
  return classes[code] || 'modified';
}

export const gitSelectionKey = (side: string, path: string): string => `${side}\0${path}`;

/** The side of the diff to show for a list: a conflicted file shows its working tree. */
export const gitDiffSide = (side: string): 'staged' | 'unstaged' => (side === 'staged' ? 'staged' : 'unstaged');

export const gitDiffKey = (repo: { path: string }, side: string, path: string): string => `${repo.path}\0${gitDiffSide(side)}\0${path}`;

export const gitEditKey = (repo: { path: string }, path: string): string => `${repo.path}\0${path}`;

export function gitSideItems(changes: GitChange[]): Item[] {
  const lists = gitSideLists(changes);
  return GIT_SIDES.flatMap(({ side }) => lists[side].map((change) => ({ side, change })));
}

/** The item to select: the one remembered, or near where it was before it left its list. */
export function gitSelectedItem(state: GitTabState, repo: { path: string }, items: Item[]): Item | null {
  const key = state.selectedFiles.get(repo.path);
  let selected: Item | null | undefined = items.find((item) => gitSelectionKey(item.side, item.change.path) === key);
  if (!selected && key) {
    const hint = state.selectionHint.get(repo.path);
    if (hint) {
      const same = items.filter((item) => item.side === hint.side);
      selected = same[Math.min(hint.index, same.length - 1)] || items.find((item) => item.change.path === hint.path) || null;
    }
  }
  return selected || items[0] || null;
}

export function gitWarnings(repo: GitRepo): string {
  const warnings: string[] = [];
  const conflicts = repo.changes.filter((change) => change.status === 'conflicted').length;
  if (repo.operation) warnings.push(`${repo.operation.charAt(0).toUpperCase()}${repo.operation.slice(1)} in progress`);
  if (conflicts) warnings.push(`${conflicts} conflicted file${conflicts === 1 ? '' : 's'}`);
  if (repo.detached) warnings.push(`Detached at ${repo.head || 'HEAD'}`);
  return warnings.join(' · ');
}

/** What a diff's file header says, in words: new, deleted, renamed, mode changed, binary. */
export function gitDiffNote(parsed: ParsedDiff | null | undefined): string {
  if (!parsed) return '';
  const notes: string[] = [];
  for (const index of parsed.header) {
    const line = present(parsed.lines[index], 'line of the diff header');
    if (line.startsWith('new file mode')) notes.push('New file');
    else if (line.startsWith('deleted file mode')) notes.push('Deleted file');
    else if (line.startsWith('rename from ')) notes.push(`Renamed from ${line.slice(12)}`);
    else if (line.startsWith('old mode ')) notes.push(`Mode ${line.slice(9)}`);
    else if (line.startsWith('new mode ')) notes.push(`→ ${line.slice(9)}`);
  }
  if (parsed.binary) notes.push('Binary file');
  return notes.join(' · ');
}

export function gitDiffSideLabel(side: Side, change: GitChange): string {
  if (side === 'merge') return 'Merge conflict';
  if (side === 'staged') return 'Staged';
  return change.status === 'untracked' ? 'Untracked' : 'Unstaged';
}

// --- The tree ---

export type TreeNode<C = GitChange> = { kind: 'folder'; name: string; children: TreeNode<C>[] } | { kind: 'file'; name: string; change: C };
export type TreeRow<C = GitChange> = { kind: 'folder'; depth: number; name: string; key: string; count: number; collapsed: boolean } | { kind: 'file'; depth: number; name: string; key: string; change: C };

const naturalCompare = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// Folders before files; a folder whose only child is a folder is merged into
// one row ("src/app"), like VS Code's compact folders.
function sortTreeLevel<C>(nodes: TreeNode<C>[]): TreeNode<C>[] {
  const sorted = nodes.map((node): TreeNode<C> => {
    if (node.kind !== 'folder') return node;
    let name = node.name;
    let children = sortTreeLevel(node.children);
    while (children.length === 1) {
      const only = present(children[0], 'only child of the folder');
      if (only.kind !== 'folder') break;
      name = `${name}/${only.name}`;
      children = only.children;
    }
    return { kind: 'folder', name, children };
  });
  sorted.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return naturalCompare(a.name, b.name);
  });
  return sorted;
}

interface BuildNode<C> {
  kind: 'folder';
  name: string;
  children: Map<string, BuildNode<C> | BuildFile<C>>;
}
interface BuildFile<C> {
  kind: 'file';
  name: string;
  change: C;
}

// Git reports paths with '/' on every platform; renames sit at their new path.
export function buildGitChangeTree<C extends { path?: unknown } = GitChange>(changes: C[]): TreeNode<C>[] {
  const root = new Map<string, BuildNode<C> | BuildFile<C>>();
  for (const change of changes) {
    const path = textOr(change.path);
    const parts = path.split('/').filter(Boolean);
    let level = root;
    for (const part of parts.slice(0, -1)) {
      let node = level.get(part);
      if (!node || node.kind !== 'folder') {
        node = { kind: 'folder', name: part, children: new Map() };
        level.set(part, node);
      }
      level = node.children;
    }
    const fileName = parts.at(-1) || path;
    level.set(`\0${fileName}`, { kind: 'file', name: fileName, change });
  }
  const toArray = (map: Map<string, BuildNode<C> | BuildFile<C>>): TreeNode<C>[] => [...map.values()].map((node): TreeNode<C> => (node.kind === 'folder' ? { kind: 'folder', name: node.name, children: toArray(node.children) } : node));
  return sortTreeLevel(toArray(root));
}

function treeFileCount<C>(node: { children: TreeNode<C>[] }): number {
  let count = 0;
  for (const child of node.children) count += child.kind === 'file' ? 1 : treeFileCount(child);
  return count;
}

// Visible rows in display order; collapsed folders keep their own row only.
export function gitTreeRows<C = GitChange>(tree: TreeNode<C>[], collapsedSet: Set<string>, keyPrefix: string, depth = 0): TreeRow<C>[] {
  const rows: TreeRow<C>[] = [];
  for (const node of tree) {
    const key = keyPrefix ? `${keyPrefix}/${node.name}` : node.name;
    if (node.kind === 'folder') {
      const collapsed = collapsedSet.has(key);
      rows.push({ kind: 'folder', depth, name: node.name, key, count: treeFileCount(node), collapsed });
      if (!collapsed) rows.push(...gitTreeRows(node.children, collapsedSet, key, depth + 1));
    } else {
      rows.push({ kind: 'file', depth, name: node.name, key, change: node.change });
    }
  }
  return rows;
}

/** Which of the two the tab of this project id is. */
export const gitVcsOf = (projectId: string): 'git' | 'hg' => splitVcsId(projectId).vcs;

/** Lines are staged one by one in Git only: Mercurial has no staging area. */
export const gitStagesLines = (projectId: string): boolean => gitVcsOf(projectId) === 'git';

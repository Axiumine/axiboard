// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Everything a row of the Changes list offers, in one menu: the same things the keys do.
import { changeMenu, type ChangeMenuAction } from '@axiboard/shared/git-change-menu';
import { canEdit } from '@axiboard/shared/git-change-actions';
import { isFolderEntry } from '@axiboard/shared/git-tree';
import type { Choice } from '../../ui/contract';
import { discard, ignore, pathsOf, stageFiles, targetOf, type Ops } from './changes-ops';
import { changesOf, type ChangeRow } from './changes-rows';

export interface MenuAsks {
  readonly ops: Ops;
  /** What the view does itself. */
  readonly lines: () => void;
  readonly edit: (row: ChangeRow) => void;
  readonly history: (folder: string) => void;
  readonly commit: (folder: string) => void;
  readonly pull: () => void;
  readonly push: () => void;
  readonly fetch: () => void;
  readonly terminal: (folder: string) => void;
  readonly impact: (folder: string) => void;
  /** All that the branch of the repository has more than its main one. */
  readonly branch: (folder: string) => void;
  /** The list of the comments of the repository. */
  readonly comments: (folder: string) => void;
  /** The lines of a file, to comment on. */
  readonly comment: (row: ChangeRow) => void;
}

const ACTIONS: readonly ChangeMenuAction[] = ['stage', 'unstage', 'discard', 'ignore', 'untrack'];

type FileOrFolder = Extract<ChangeRow, { kind: 'file' | 'folder' }>;

const isItem = (row: ChangeRow): row is FileOrFolder => row.kind === 'file' || row.kind === 'folder';

/** A file of what is staged or not, whose lines can be commented: not a conflict, nor a folder listed as one entry. */
export const canComment = (row: ChangeRow): boolean => row.kind === 'file' && row.section.side !== null && !isFolderEntry(row.change.path);

function rowChoices(row: ChangeRow, { ops }: MenuAsks): Choice[] {
  if (!isItem(row)) return [];
  const can = { stage: true, discard: ops.link.has('discard-project-git-files'), ignore: ops.link.has('ignore-project-git-paths'), folded: row.repo.untrackedFolded === true, hg: ops.vcs === 'hg' };
  const entries = changeMenu(row.section, targetOf(row), changesOf(row.repo), can).map((entry) => ({ id: entry.action, title: entry.label }));
  if (row.kind !== 'file') return entries;
  // Mercurial has no index: its files are committed whole.
  const lines = row.section.side && ops.vcs !== 'hg' ? [{ id: 'lines', title: 'Stage or unstage hunks and lines' }] : [];
  const edit = canEdit(row.change) && ops.link.has('read-project-git-edit-file') ? [{ id: 'edit', title: 'Edit the file' }] : [];
  const comment = canComment(row) ? [{ id: 'comment', title: 'Comment on lines' }] : [];
  return [...entries, ...lines, ...edit, ...comment];
}

function repoChoices(row: ChangeRow, { ops }: MenuAsks): Choice[] {
  if (!row.repo.git) return [];
  const impact = ops.vcs !== 'hg' && ops.link.has('get-knowledge-status') ? [{ id: 'impact', title: 'Impact of the uncommitted changes' }] : [];
  return [{ id: 'commit', title: 'Commit what is staged' }, { id: 'pull', title: 'Pull' }, { id: 'push', title: 'Push' }, { id: 'fetch', title: 'Fetch from all remotes' }, { id: 'history', title: 'History' }, { id: 'terminal', title: 'Open a Terminal for this Repository' }, ...impact];
}

export const menuOf = (row: ChangeRow, asks: MenuAsks): Choice[] => [...rowChoices(row, asks), ...repoChoices(row, asks)];

/** What the menu's own entries for a file or folder do. */
function runChange(row: FileOrFolder, action: ChangeMenuAction, ops: Ops): void {
  if (action === 'discard') void discard(ops, row.repo, targetOf(row));
  else if (action === 'ignore' || action === 'untrack') void ignore(ops, row, action === 'untrack');
  else {
    const asked = pathsOf(row);
    if (asked) void stageFiles(ops, row.repo.path, asked);
  }
}

export function runChoice(row: ChangeRow, id: string, asks: MenuAsks): void {
  const own: Record<string, () => void> = {
    lines: asks.lines,
    edit: () => asks.edit(row),
    comment: () => asks.comment(row),
    pull: asks.pull,
    push: asks.push,
    fetch: asks.fetch,
    history: () => asks.history(row.repo.path),
    commit: () => asks.commit(row.repo.path),
    terminal: () => asks.terminal(row.repo.path),
    impact: () => asks.impact(row.repo.path),
  };
  const run = own[id];
  if (run) run();
  // The rest are of a file or folder, and only their rows offer them.
  else for (const item of [row].filter(isItem)) for (const action of ACTIONS.filter((one) => one === id)) runChange(item, action, asks.ops);
}

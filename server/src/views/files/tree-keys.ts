// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the explorer.
import { invertSelection, togglePicked } from '@axiboard/shared/file-selection';
import { parentRelative } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { KeyBinding, ViewTarget } from '../../ui/contract';
import { whoKeys } from '../agents/file-agents';
import { createEntry, duplicateEntry, pasteClip, renameEntry, trashEntries, type Clip, type Explorer } from './tree-commands';
import { saveCopies } from './save-copy';
import type { Tree } from './use-tree';

export interface TreeContext {
  readonly tree: Tree;
  readonly explorer: Explorer;
  readonly projectId: string;
  readonly clip: Clip | null;
  readonly take: (clip: Clip) => void;
  readonly go: (viewId: string, target: ViewTarget) => void;
}

/** Enter on a row: a folder opens or closes, a file goes to the editor. */
export function openRow({ tree, explorer, projectId, go }: TreeContext, { relativePath, type }: FileEntry): void {
  if (type === 'directory') tree.open(relativePath, !tree.expanded.has(relativePath));
  else go('files.editor', { projectId, folder: explorer.root, focusOn: { path: relativePath } });
}

const after = (tree: Tree, command: Promise<boolean>): void => void command.then((changed) => changed && tree.changed());

/** The key that pastes: named only when there is something to paste. */
function pasteKey({ tree, explorer, clip }: TreeContext): KeyBinding {
  const run = (): void => {
    if (clip) after(tree, pasteClip(explorer, clip, tree.current));
  };
  return clip ? { key: 'v', label: 'paste', run } : { key: 'v', run };
}

function moveKeys({ tree }: TreeContext): KeyBinding[] {
  const { current, expanded } = tree;
  const isFolder = current?.type === 'directory';
  const rel = current?.relativePath ?? '';
  return [
    { key: 'right', run: () => isFolder && tree.open(rel, true) },
    {
      key: 'left',
      run: () => {
        if (isFolder && expanded.has(rel)) tree.open(rel, false);
        else if (parentRelative(rel)) tree.select(parentRelative(rel));
      },
    },
    { key: 'space', label: 'tick', run: () => rel && tree.mark(togglePicked(tree.marked, rel)) },
    { key: 'a', run: () => tree.mark(new Set(tree.rows.map((row) => row.entry.relativePath))) },
    {
      key: 'i',
      run: () =>
        tree.mark(
          invertSelection(
            tree.rows.map((row) => row.entry.relativePath),
            tree.marked,
          ),
        ),
    },
    { key: 'escape', run: () => tree.mark(new Set()) },
    { key: 'shift+r', run: tree.listing.reload },
  ];
}

function changeKeys(context: TreeContext): KeyBinding[] {
  const { tree, explorer, take } = context;
  const { current, chosen } = tree;
  const taking = (mode: Clip['mode']): void => {
    if (chosen.length) take({ root: explorer.root, rels: chosen.map((entry) => entry.relativePath), mode });
  };
  return [
    { key: 'n', label: 'new file', run: () => after(tree, createEntry(explorer, current, 'file')) },
    { key: 'shift+n', label: 'new folder', run: () => after(tree, createEntry(explorer, current, 'folder')) },
    { key: 'r', label: 'rename', run: () => current && after(tree, renameEntry(explorer, current)) },
    { key: 'd', label: 'duplicate', run: () => current && after(tree, duplicateEntry(explorer, current)) },
    { key: 'c', label: 'copy', run: () => taking('copy') },
    { key: 'x', label: 'cut', run: () => taking('move') },
    pasteKey(context),
    { key: 'delete', label: 'trash', run: () => after(tree, trashEntries(explorer, chosen)) },
    { key: 'w', label: 'save a copy', run: () => void saveCopies(explorer, chosen) },
  ];
}

function viewKeys({ tree, explorer, projectId, go }: TreeContext): KeyBinding[] {
  const at = { projectId, folder: explorer.root };
  const { current } = tree;
  return [
    {
      key: 't',
      label: 'timeline',
      run: () => current && go('files.timeline', { ...at, focusOn: { path: current.relativePath, ...(current.type === 'directory' ? { dir: '1' } : {}) } }),
    },
    { key: 's', label: 'search', run: () => go('search.text', at) },
    { key: 'f', label: 'find file', run: () => go('search.files', at) },
    { key: 'e', run: () => go('files.env', at) },
    { key: 'o', run: () => go('files.listed', {}) },
    // The file's functions, classes and routes in the code graph, as the desktop's menu of a file has it.
    { key: 'y', label: 'symbols', run: () => current?.type === 'file' && go('knowledge.graph', { ...at, focusOn: { tab: 'search', files: current.relativePath } }) },
    whoKeys({ open: go }, current?.type === 'file' ? `${explorer.root}/${current.relativePath}` : ''),
  ];
}

export const treeKeys = (context: TreeContext): KeyBinding[] => [...moveKeys(context), ...changeKeys(context), ...viewKeys(context)];

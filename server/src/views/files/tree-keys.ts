// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the explorer.
import { invertSelection, togglePicked } from '@axiboard/shared/file-selection';
import { parentRelative, pasteTarget } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { KeyBinding } from '../../ui/contract';
import { escapeIsHeld } from '../../ui/hooks';
import { whoKeys } from '../agents/file-agents';
import { createEntry, duplicateEntry, pasteClip, renameEntry, trashEntries, type Clip } from './tree-commands';
import { saveCopies } from './save-copy';
import { after, openBeside, openFile, openMenu, openTimeline, type TreeContext } from './tree-menu';
import { moveFilesHere } from './move-in';

/** Enter on a row: a folder opens or closes, a file goes to the editor. */
export function openRow(context: TreeContext, { relativePath, type }: FileEntry): void {
  const { tree } = context;
  if (type === 'directory') tree.open(relativePath, !tree.expanded.has(relativePath));
  else openFile(context, relativePath);
}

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
    // The Escape that closes a filter leaves the ticks.
    {
      key: 'escape',
      run: () => {
        if (!escapeIsHeld()) tree.mark(new Set());
      },
    },
    { key: 'shift+r', run: tree.listing.reload },
  ];
}

/** Asks the name of a new file of the folder the cursor is in, and makes it. */
export const newFile = ({ tree, explorer }: TreeContext): void => after(tree, createEntry(explorer, tree.current, 'file'));

function changeKeys(context: TreeContext): KeyBinding[] {
  const { tree, explorer, take } = context;
  const { current, chosen } = tree;
  const taking = (mode: Clip['mode']): void => {
    if (chosen.length) take({ root: explorer.root, rels: chosen.map((entry) => entry.relativePath), mode });
  };
  return [
    { key: 'n', label: 'new file', run: () => newFile(context) },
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

/** The keys of what the menu has too. */
function menuKeys(context: TreeContext): KeyBinding[] {
  const { tree, explorer, copy } = context;
  const { current } = tree;
  const copyPath = (root: string): void => {
    if (current) copy(`${root}${current.relativePath}`);
  };
  return [
    { key: '.', label: 'menu', run: () => void openMenu(context, current) },
    { key: 'p', label: 'copy path', run: () => copyPath(`${explorer.root}/`) },
    { key: 'shift+p', label: 'copy relative path', run: () => copyPath('') },
    { key: 'ctrl+return', label: 'open to the side', run: () => current?.type === 'file' && openBeside(context, current.relativePath) },
    { key: 'm', label: 'move files here', run: () => after(tree, moveFilesHere(explorer, pasteTarget(current))) },
  ];
}

function viewKeys({ tree, explorer, projectId, go }: TreeContext): KeyBinding[] {
  const at = { projectId, folder: explorer.root };
  const { current } = tree;
  return [
    { key: 't', label: 'timeline', run: () => current && openTimeline({ go, projectId, explorer }, current) },
    { key: 's', label: 'search', run: () => go('search.text', at) },
    { key: 'f', label: 'find file', run: () => go('search.files', at) },
    { key: 'e', run: () => go('files.env', at) },
    { key: 'o', run: () => go('files.listed', {}) },
    // The file's functions, classes and routes in the code graph, as the desktop's menu of a file has it.
    { key: 'y', label: 'symbols', run: () => current?.type === 'file' && go('knowledge.graph', { ...at, focusOn: { tab: 'search', files: current.relativePath } }) },
    whoKeys({ open: go }, current?.type === 'file' ? `${explorer.root}/${current.relativePath}` : ''),
  ];
}

export const treeKeys = (context: TreeContext): KeyBinding[] => [...moveKeys(context), ...changeKeys(context), ...menuKeys(context), ...viewKeys(context)];

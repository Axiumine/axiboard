// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a row of the tree, with the desktop's words in its order: '.' or a right click.
import { parentRelative, pasteTarget } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { Choice, ViewTarget } from '../../ui/contract';
import { attempt } from '../../ui/attempt';
import { plainText } from '../../ui/plain-text';
import { openRepoTerminal } from '../git/repo-terminal';
import { comparedFrom, compareTarget, selectForCompare, sideTarget } from './compare';
import { moveFilesHere } from './move-in';
import { openWith } from './open-with';
import { addToChat, addToNewChat, chatChoice, chatClis, runningChats } from './tree-chat';
import { createEntry, duplicateEntry, pasteClip, renameEntry, trashEntries, type Clip, type Explorer } from './tree-commands';
import type { TerminalDeps } from './tree-reach';
import type { Tree } from './use-tree';

export interface TreeContext {
  readonly tree: Tree;
  readonly explorer: Explorer;
  readonly projectId: string;
  readonly clip: Clip | null;
  readonly take: (clip: Clip) => void;
  readonly go: (viewId: string, target: ViewTarget) => void;
  readonly reach: TerminalDeps;
  readonly copy: (text: string) => unknown;
}

interface MenuItem extends Choice {
  readonly run: () => unknown;
}

const item = (title: string, run: () => unknown, more: Omit<Choice, 'id' | 'title'> = {}): MenuItem => ({ id: title, title, run, ...more });

/** After a command that may change the folders, they are read again. */
export const after = (tree: Tree, command: Promise<boolean>): void => void command.then((changed) => changed && tree.changed());

const fullPath = ({ explorer }: TreeContext, relativePath: string): string => (relativePath ? `${explorer.root}/${relativePath}` : explorer.root);

type Where = Pick<TreeContext, 'projectId' | 'explorer' | 'go'>;

const at = ({ projectId, explorer }: Omit<Where, 'go'>): ViewTarget => ({ projectId, folder: explorer.root });

/** Opens a file in the editor. */
export function openFile(context: TreeContext, relativePath: string): void {
  context.go('files.editor', { ...at(context), focusOn: { path: relativePath } });
}

export function openBeside(context: TreeContext, relativePath: string): void {
  const { viewId, target } = sideTarget(context.reach.link, context.projectId, { root: context.explorer.root, rel: relativePath });
  context.go(viewId, target);
}

export const openTimeline = (where: Where, { relativePath, type }: FileEntry): void => where.go('files.timeline', { ...at(where), focusOn: { path: relativePath, ...(type === 'directory' ? { dir: '1' } : {}) } });

function fileItems(context: TreeContext, entry: FileEntry): MenuItem[] {
  const { projectId, reach, go } = context;
  const filePath = fullPath(context, entry.relativePath);
  const folder = fullPath(context, parentRelative(entry.relativePath));
  return [
    item('Open to the Side', () => openBeside(context, entry.relativePath), entry.viewable ? {} : { disabled: true }),
    item('Open With…', () => openWith(reach, { path: filePath, folder, projectId, viewable: entry.viewable }, () => openFile(context, entry.relativePath))),
    item('Who changed it', () => go('agents.who', { focusOn: { filePath } })),
  ];
}

/** "Select for Compare", and "Compare with Selected" once another file is selected. */
function compareItems(context: TreeContext, entry: FileEntry): MenuItem[] {
  const source = comparedFrom(context.reach.link);
  const here = { root: context.explorer.root, rel: entry.relativePath };
  const select = item('Select for Compare', () => selectForCompare(context.reach.link, here));
  if (!source || (source.root === here.root && source.rel === here.rel)) return [select];
  return [select, item('Compare with Selected', () => context.go('files.compare', compareTarget(context.projectId, source, here)), { detail: plainText(source.rel) })];
}

function folderItems(context: TreeContext, entry: FileEntry | null): MenuItem[] {
  const { tree, explorer, go } = context;
  const within = entry?.relativePath ?? '';
  return [item('New File…', () => after(tree, createEntry(explorer, entry, 'file'))), item('New Folder…', () => after(tree, createEntry(explorer, entry, 'folder'))), item('Find in Folder…', () => go('search.text', { ...at(context), focusOn: { within } }))];
}

/** Which running chat takes the file, asked only where there are several. */
async function toRunningChat({ reach, projectId }: TreeContext, filePath: string): Promise<void> {
  const chats = await runningChats(reach.link, projectId);
  if (!chats.length) {
    reach.dialogs.notice('There is no running chat to add to.', 'error');
    return;
  }
  // One alone is its own id.
  const picked = chats.length > 1 ? await reach.dialogs.pick({ title: 'Add to Chat', choices: chats.map(chatChoice) }) : chats.map((session) => session.sessionId).join('');
  const chosen = chats.find((session) => session.sessionId === picked);
  if (chosen) await addToChat(reach, chosen, filePath);
}

async function toNewChat({ reach, projectId }: TreeContext, filePath: string): Promise<void> {
  const [choices, tree] = await Promise.all([chatClis(reach.link), reach.link.request('get-project-tree', false)]);
  const project = tree.projects.find((one) => one.id === projectId);
  if (!project) throw new Error('This project is gone.');
  const runtime = await reach.dialogs.pick({ title: 'Add to New Chat', choices });
  if (runtime !== null) await addToNewChat(reach, { projectId, projectPath: project.defaultCwd || project.root, runtime, filePath });
}

/** The row the menu is of, or every ticked row where it is one of them: a right click may be on another than the cursor's. */
const meant = (tree: Tree, entry: FileEntry): readonly FileEntry[] => (tree.marked.has(entry.relativePath) ? tree.chosen : [entry]);

/** What goes with any row, and with the folder itself: terminal, chats and the Timeline. */
function entryItems(context: TreeContext, entry: FileEntry): MenuItem[] {
  const { tree, explorer, take, go } = context;
  const kind = entry.type === 'directory' ? 'Folder' : 'File';
  const filePath = fullPath(context, entry.relativePath);
  const taking = (mode: Clip['mode']): void => take({ root: explorer.root, rels: meant(tree, entry).map((one) => one.relativePath), mode });
  const symbols = entry.type === 'directory' ? [] : [item('Symbols in Node Knowledge', () => go('knowledge.graph', { ...at(context), focusOn: { tab: 'search', files: entry.relativePath } }))];
  return [item(`Add ${kind} to Chat`, () => toRunningChat(context, filePath)), item(`Add ${kind} to New Chat`, () => toNewChat(context, filePath)), item('Open Timeline', () => openTimeline(context, entry)), ...symbols, item('Cut', () => taking('move')), item('Copy', () => taking('copy'))];
}

function changeItems(context: TreeContext, entry: FileEntry): MenuItem[] {
  const { tree, explorer } = context;
  return [item('Copy Relative Path', () => context.copy(entry.relativePath)), item('Rename…', () => after(tree, renameEntry(explorer, entry))), item('Delete', () => after(tree, trashEntries(explorer, meant(tree, entry)))), item('Duplicate', () => after(tree, duplicateEntry(explorer, entry)))];
}

/** The menu of a row, or of the folder itself where there is none. */
function menuItems(context: TreeContext, entry: FileEntry | null): MenuItem[] {
  const { tree, explorer, reach, projectId, clip } = context;
  const folder = pasteTarget(entry);
  const isFile = entry !== null && entry.type !== 'directory';
  const own = isFile ? fileItems(context, entry) : folderItems(context, entry);
  const pasting = (): void => {
    if (clip) after(tree, pasteClip(explorer, clip, entry));
  };
  return [
    ...own,
    item('Open in Integrated Terminal', () => openRepoTerminal(reach, { id: projectId, folder: fullPath(context, folder) })),
    ...(isFile ? compareItems(context, entry) : []),
    ...(entry ? entryItems(context, entry) : []),
    item('Paste', pasting, clip ? {} : { disabled: true }),
    item('Copy Path', () => context.copy(fullPath(context, entry?.relativePath ?? ''))),
    ...(entry ? changeItems(context, entry) : []),
    item('Move files here…', () => after(tree, moveFilesHere(explorer, folder))),
    item('Expand All', () => tree.expandAll()),
    item('Collapse All', () => tree.collapseAll()),
  ];
}

export async function openMenu(context: TreeContext, entry: FileEntry | null): Promise<void> {
  const { dialogs } = context.reach;
  const items = menuItems(context, entry);
  const title = plainText(entry?.name ?? String(context.explorer.root.split('/').pop()));
  const picked = await dialogs.pick({ title, choices: items });
  const chosen = items.find((one) => one.id === picked);
  await attempt(dialogs, () => Promise.resolve(chosen?.run()));
}

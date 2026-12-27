// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions on a tree's files and folders: new, rename, delete, cut / copy / paste,
// duplicate, compare and open with another application.
import { present } from '../../../common/present';
import { messageIn } from '../../../common/unknown-values';
import * as FileSelection from '../../../../shared/src/file-selection';
import { alertOnTarget } from '../../ui/overlay-target';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { rememberOpenWithApp } from '../files-common/open-with';
import type { FilesProject as Project } from '../files-common/paths';
import { projectEntryPath } from '../viewer/file-actions';
import type { PasteSource } from './file-list-events';
import { showDiffView } from './files-diff';
import { openFileInProjectEditor } from './files-editors';
import { env } from './files-env';
import { applyProjectFileAction } from './files-follow';
import { filesState, kept } from './files-store';
import { asked, callFailed } from './files-tab-state';
import type { ActionResult, CompareSource, DirEntry, FilesState, ReadResult } from './files-tab-state';
import { renderFileTree, rerenderFilesTree } from './files-tree';

type Answer = ActionResult | null | undefined;

export async function explorerResult(project: Project, result: Answer, fallback: string): Promise<ActionResult | null> {
  if (!result?.ok) {
    alertOnTarget(result?.error || fallback);
    return null;
  }
  if (result.cancelled) return null;
  await applyProjectFileAction(result);
  // A session's file browser follows renames and moves the same way.
  if (['rename', 'trash', 'trash-many', 'move'].some((action) => action === result.action)) await env.applyBrowserFileAction(result);
  return result;
}

/** Why something that only answers yes or no was refused. */
function sayFailure(result: { ok?: boolean; error?: string } | null | undefined, fallback: string): void {
  if (!result?.ok) alertOnTarget(result?.error || fallback);
}

/** Renaming or deleting an item with an open diff would leave the diff without its file. */
function heldByDiff(root: string, rel: string, action: string): boolean {
  return (action === 'rename' || action === 'trash') && !env.canManageBrowserEntry(root, rel);
}

export async function explorerManage(project: Project, root: string, entry: DirEntry, action: string): Promise<void> {
  if (heldByDiff(root, entry.relativePath, action)) {
    alertOnTarget('Resolve or close the open diff for this item before changing it.');
    return;
  }
  let name: string | null | undefined;
  if (action === 'rename') {
    name = await showPromptDialog({ title: 'Rename ' + entry.name, label: 'Name', value: entry.name, confirm: 'Rename' });
    if (!name || name === entry.name) return;
  }
  const result = await asked(() => window.api.manageProjectEntry(root, entry.relativePath, action, name));
  if (action === 'reveal' || action === 'open-folder') {
    sayFailure(result, 'Could not show the item.');
    return;
  }
  await explorerResult(project, result, 'Could not complete the file action.');
}

function askEntryName(root: string, folderRel: string, kind: 'file' | 'folder'): Promise<string | null | undefined> {
  const base = env.pathBasename(root);
  const where = folderRel ? `${base}/${folderRel}` : base;
  return showPromptDialog({
    title: kind === 'file' ? 'New File' : 'New Folder',
    label: 'Name',
    confirm: 'Create',
    placeholder: kind === 'file' ? 'notes.md' : 'docs',
    help: `In ${where}. Use / to create folders on the way, as in docs/notes.md.`,
  });
}

export async function explorerNewEntry(project: Project, root: string, folderRel: string, kind: 'file' | 'folder'): Promise<void> {
  const name = await askEntryName(root, folderRel, kind);
  if (!name) return;
  const result = await asked(() => window.api.createProjectEntry(root, folderRel, name, kind));
  const made = await explorerResult(project, result, `Could not create the ${kind}.`);
  if (!made) return;
  const state = filesState(project, root);
  // Show the new entry: open the folders on the way, and open a new file in the editor.
  const relativePath = present(made.relativePath, 'new entry path');
  const parts = relativePath.split(/[\\/]/);
  for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join('/'));
  if (kind === 'folder') state.expanded.add(relativePath);
  await rerenderFilesTree();
  if (kind === 'file') await openFileInProjectEditor(project, relativePath, { root });
}

export function explorerClip(_project: Project, root: string, entry: DirEntry, mode: 'copy' | 'cut'): void {
  kept.clipboard = { mode, root, rel: entry.relativePath, name: entry.name, isDir: entry.type === 'directory' };
  void rerenderFilesTree();
}

/** The folder an action on a row works in: the folder itself, or a file's; the root for no row. */
export function targetFolder(entry: DirEntry | null): string {
  if (!entry) return '';
  return entry.type === 'directory' ? entry.relativePath : env.parentRelative(entry.relativePath);
}

export async function explorerPaste(project: Project, root: string, entry: DirEntry | null, dropped?: PasteSource): Promise<void> {
  const clip = dropped ?? kept.clipboard;
  if (!clip) return;
  const folderRel = targetFolder(entry);
  const result = await asked(() => window.api.pasteProjectEntry(clip.root, clip.rel, root, folderRel, clip.mode === 'cut' ? 'move' : 'copy'));
  if (!dropped && clip.mode === 'cut' && result?.ok) kept.clipboard = null;
  if (!(await explorerResult(project, result, 'Could not paste.'))) return;
  if (folderRel) filesState(project, root).expanded.add(folderRel);
  await rerenderFilesTree();
}

export async function explorerDuplicate(project: Project, root: string, entry: DirEntry): Promise<void> {
  const result = await asked(() => window.api.duplicateProjectEntry(root, entry.relativePath));
  await explorerResult(project, result, 'Could not duplicate the item.');
}

/** After a delete of the ticked entries: what could not go stays ticked. */
async function afterTrash(project: Project, result: ActionResult, state: FilesState, list: () => HTMLElement | null): Promise<void> {
  const failed = new Set((result.failed || []).map((item) => item.rel));
  state.picked = new Set([...state.picked].filter((rel) => failed.has(rel)));
  // When everything went, selection ends.
  if (!failed.size) state.selecting = false;
  if (result.removed?.length) await explorerResult(project, result, 'Could not move the items to the Trash.');
  else {
    const el = list();
    if (el) await renderFileTree(project, el, state);
  }
  if (failed.size) alertOnTarget(FileSelection.failuresText(result.failed));
}

/** Move the ticked entries to the Trash, after one question from main. */
export async function explorerTrashPicked(project: Project, root: string, state: FilesState, list: () => HTMLElement | null): Promise<void> {
  const rels = FileSelection.topLevelPicks([...state.picked]);
  if (!rels.length) return;
  const blocked = rels.filter((rel) => !env.canManageBrowserEntry(root, rel));
  if (blocked.length) {
    alertOnTarget(`Resolve or close the open diff before deleting:\n${blocked.join('\n')}`);
    return;
  }
  const result = await asked(() => window.api.trashProjectEntries(root, rels));
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not move the items to the Trash.');
    return;
  }
  if (result.cancelled) return;
  await afterTrash(project, result, state, list);
}

/** The text of a file read to be compared; null, having said why, when it has none. */
function comparedText(side: CompareSource, result: ReadResult | null | undefined): string | null {
  if (!result?.ok) {
    alertOnTarget(`${side.name}: ${result?.error || 'Could not read the file.'}`);
    return null;
  }
  if (typeof result.content !== 'string') {
    alertOnTarget(`${side.name} is not a text file, so it cannot be compared.`);
    return null;
  }
  return result.content;
}

export async function compareProjectFiles(project: Project, left: CompareSource, right: CompareSource): Promise<void> {
  const read = (side: CompareSource) => window.api.readProjectFile(side.root, side.rel).catch(callFailed);
  const [a, b] = await Promise.all([read(left), read(right)]);
  const oldContent = comparedText(left, a);
  if (oldContent === null) return;
  const newContent = comparedText(right, b);
  if (newContent === null) return;
  showDiffView(project, { title: `${left.name} ↔ ${right.name}`, detail: `${left.rel} ↔ ${right.rel}`, oldContent, newContent, filename: right.name });
}

export async function openWithApp(root: string, rel: string, appPath: string | null): Promise<void> {
  const result = await asked(() => window.api.openFileWithApp(projectEntryPath(root, rel), root, appPath));
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not open the file.');
    return;
  }
  if (result.appPath) rememberOpenWithApp({ path: result.appPath, name: result.appName });
}

export async function openWithDefaultApp(root: string, rel: string): Promise<void> {
  try {
    const opened = await window.api.openFileExternally(projectEntryPath(root, rel), root);
    sayFailure(opened, 'Could not open the file in its default application.');
  } catch (err) {
    alertOnTarget(messageIn(err) || 'Could not open the file in its default application.');
  }
}

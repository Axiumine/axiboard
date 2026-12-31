// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Shared context menu for the project Files tab and the session file browser.
// Uses the app's context menu and prompt components from projects-view.js.
// Was file-actions.js. The explorers' refresh after a file action (applyProjectFileAction,
// applyBrowserFileAction, canManageBrowserEntry) belong to index.html only: viewerPageHooks.

import { alertOnTarget } from '../../ui/overlay-target';
import { ICONS, PICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { viewerPageHooks } from './page-hooks';
import { messageOf } from '../../../common/unknown-values';
import { openWhoChanged, WHO_CHANGED } from '../checks/who-changed';

/** A change a file action made (main's manageProjectEntry result), or several moved at once. */
export interface FileActionChange {
  changes?: FileActionChange[];
  projectPath?: string;
  relativePath?: string;
  newProjectPath?: string;
  newRelativePath?: string;
  filePath?: string;
  newFilePath?: string;
}

/** A row of the Files tab or the session file browser. */
export interface FileEntry {
  name: string;
  relativePath: string;
  type?: string;
  viewable?: boolean;
}

/** An item of the app's context menu (showContextMenu). */
export interface FileMenuItem {
  head?: string;
  label?: string;
  icon?: string;
  disabled?: boolean;
  danger?: boolean;
  sep?: boolean;
  onClick?: (() => unknown) | undefined;
}

export function projectEntryPath(root: string, relativePath = ''): string {
  const separator = window.api.platform === 'win32' ? '\\' : '/';
  return root.replace(/[\\/]$/, '') + (relativePath ? separator + relativePath : '');
}

/** A path as it is compared: with forward slashes, and on Windows without regard to case. */
function comparable(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  return window.api.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/** What a change moved: each path from where it was to where it is (nothing where it went). */
function movesOf(change: FileActionChange): [string, string | false | undefined][] {
  return [
    // A move can land in another root (newProjectPath): a folder attached to the same project.
    [projectEntryPath(String(change.projectPath), change.relativePath), change.newRelativePath && projectEntryPath(change.newProjectPath || String(change.projectPath), change.newRelativePath)],
    [String(change.filePath), change.newFilePath],
  ];
}

export function remapFileActionPath(value: string | null | undefined, change: FileActionChange): string | null | undefined {
  if (!value) return value;
  // Several entries moved to the Trash at once: the first one that holds it decides.
  if (Array.isArray(change.changes)) {
    for (const one of change.changes) {
      const mapped = remapFileActionPath(value, one);
      if (mapped !== value) return mapped;
    }
    return value;
  }
  for (const [from, to] of movesOf(change)) {
    const key = comparable(from);
    if (comparable(value) === key || comparable(value).startsWith(key + '/')) {
      return to ? to + value.slice(from.length) : null;
    }
  }
  return value;
}

export function remapFileActionRelative(root: string, relativePath: string | null | undefined, change: FileActionChange): string | null | undefined {
  if (!relativePath) return relativePath;
  const original = projectEntryPath(root, relativePath);
  const mapped = remapFileActionPath(original, change);
  if (mapped === original) return relativePath;
  if (mapped === null) return null;
  // Moved into another folder altogether: gone from this one.
  const base = projectEntryPath(root);
  if (!comparable(String(mapped)).startsWith(comparable(base) + '/')) return null;
  return String(mapped).slice(base.length + 1);
}

// A preview read stays side-effect free; only user-initiated open flows call
// this fallback after their stale-request checks. Preserve the current editor.
export async function openUnsupportedFile(result: { code?: string } | null | undefined, filePath: string, projectRoot?: string): Promise<boolean> {
  if (result?.code !== 'PREVIEW_UNAVAILABLE') return false;
  try {
    const opened = await window.api.openFileExternally(filePath, projectRoot);
    if (!opened?.ok) alertOnTarget(opened?.error || 'Could not open the file in its default application.');
  } catch (error) {
    alertOnTarget(messageOf(error) || 'Could not open the file in its default application.');
  }
  return true;
}

/** What the file manager of this system is called. */
function fileManagerName(): string {
  if (window.api.platform === 'darwin') return 'Finder';
  return window.api.platform === 'win32' ? 'Explorer' : 'File Manager';
}

/** The actions that change the entry: the others only show it. */
const changesEntry = (action: string): boolean => action === 'rename' || action === 'trash';

/** Whether the entry may be changed: not while its diff is open, which the user is told. */
function mayChange(root: string, entry: FileEntry): boolean {
  // Only index.html has an explorer (the hook is set there): another window has nothing to refuse.
  if (viewerPageHooks.canManageBrowserEntry && !viewerPageHooks.canManageBrowserEntry(root, entry.relativePath)) {
    alertOnTarget('Resolve or close the open diff for this item before changing it.');
    return false;
  }
  return true;
}

/** The new name asked for; null when the entry keeps its own. */
async function askNewName(entry: FileEntry): Promise<string | null> {
  const name = await showPromptDialog({ title: 'Rename ' + entry.name, label: 'Name', value: entry.name, confirm: 'Rename' });
  return !name || name === entry.name ? null : name;
}

/** Has main do the action; the explorers then show what it changed. */
async function manageEntry(root: string, entry: FileEntry, action: string, name: string | undefined): Promise<void> {
  const result = await window.api.manageProjectEntry(root, entry.relativePath, action, name);
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not complete the file action.');
    return;
  }
  if (result.cancelled || !changesEntry(action)) return;
  if (viewerPageHooks.applyProjectFileAction) await viewerPageHooks.applyProjectFileAction(result);
  if (viewerPageHooks.applyBrowserFileAction) await viewerPageHooks.applyBrowserFileAction(result);
}

export function fileEntryMenuItems(root: string, entry: FileEntry, open?: () => unknown): FileMenuItem[] {
  const manager = fileManagerName();
  const trash = window.api.platform === 'win32' ? 'Recycle Bin' : 'Trash';
  const run = (action: string) => async () => {
    try {
      let name: string | undefined;
      if (changesEntry(action) && !mayChange(root, entry)) return;
      if (action === 'rename') {
        const asked = await askNewName(entry);
        if (asked === null) return;
        name = asked;
      }
      await manageEntry(root, entry, action, name);
    } catch (err) {
      alertOnTarget(messageOf(err) || 'Could not complete the file action.');
    }
  };
  return [
    { head: entry.name },
    entry.type === 'directory' ? { label: 'Open folder', icon: ICONS.folderOpen(14), onClick: run('open-folder') } : { label: entry.viewable ? 'Open in editor / preview' : 'Open in default application', icon: entry.viewable ? PICONS.file(14) : ICONS.fileOutput(14), disabled: entry.type !== 'file', onClick: open },
    { label: 'Reveal in ' + manager, icon: ICONS.folderOpen(14), onClick: run('reveal') },
    { label: WHO_CHANGED, icon: PICONS.clock(14), disabled: entry.type !== 'file', onClick: () => openWhoChanged(projectEntryPath(root, entry.relativePath)) },
    { sep: true },
    { label: 'Copy path', onClick: () => window.api.writeClipboard(projectEntryPath(root, entry.relativePath)) },
    { label: 'Copy relative path', onClick: () => window.api.writeClipboard(entry.relativePath) },
    { sep: true },
    { label: 'Rename…', icon: PICONS.pencil(14), onClick: run('rename') },
    { label: 'Move to ' + trash + '…', icon: PICONS.trash(14), danger: true, onClick: run('trash') },
  ];
}

export function bindFileEntryMenu(row: HTMLElement, root: string, entry: FileEntry, open?: () => unknown): void {
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    showContextMenu(fileEntryMenuItems(root, entry, open), { x: event.clientX, y: event.clientY });
  });
  row.addEventListener('keydown', (event) => {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    event.stopPropagation();
    showContextMenu(fileEntryMenuItems(root, entry, open), { anchor: row });
  });
}

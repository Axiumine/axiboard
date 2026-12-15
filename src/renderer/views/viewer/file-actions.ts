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
  onClick?: () => unknown;
}

interface ManageResult { ok?: boolean; error?: string; cancelled?: boolean }
interface OpenResult { ok?: boolean; error?: string }

export function projectEntryPath(root: string, relativePath = ''): string {
  const separator = window.api.platform === 'win32' ? '\\' : '/';
  return root.replace(/[\\/]$/, '') + (relativePath ? separator + relativePath : '');
}

export function remapFileActionPath(value: string | null | undefined, change: FileActionChange): string | null | undefined {
  if (!value) return value;
  // Several entries moved to the Trash at once: the first one that holds it decides.
  if (Array.isArray(change?.changes)) {
    for (const one of change.changes) {
      const mapped = remapFileActionPath(value, one);
      if (mapped !== value) return mapped;
    }
    return value;
  }
  const normalize = (path: string) => {
    const normalized = path.replace(/\\/g, '/');
    return window.api.platform === 'win32' ? normalized.toLowerCase() : normalized;
  };
  const sources: [string, string | false | undefined][] = [
    // A move can land in another root (newProjectPath): a folder attached to the same project.
    [projectEntryPath(change.projectPath as string, change.relativePath), change.newRelativePath && projectEntryPath(change.newProjectPath || change.projectPath as string, change.newRelativePath)],
    [change.filePath as string, change.newFilePath],
  ];
  for (const [from, to] of sources) {
    const key = normalize(from);
    if (normalize(value) === key || normalize(value).startsWith(key + '/')) {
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
  const normalize = (path: string) => {
    const normalized = path.replace(/\\/g, '/');
    return window.api.platform === 'win32' ? normalized.toLowerCase() : normalized;
  };
  if (!normalize(mapped as string).startsWith(normalize(base) + '/')) return null;
  return (mapped as string).slice(base.length + 1);
}

// A preview read stays side-effect free; only user-initiated open flows call
// this fallback after their stale-request checks. Preserve the current editor.
export async function openUnsupportedFile(result: { code?: string } | null | undefined, filePath: string, projectRoot?: string): Promise<boolean> {
  if (result?.code !== 'PREVIEW_UNAVAILABLE') return false;
  try {
    const opened = await window.api.openFileExternally(filePath, projectRoot) as OpenResult | null | undefined;
    if (!opened?.ok) alertOnTarget(opened?.error || 'Could not open the file in its default application.');
  } catch (error) {
    alertOnTarget((error as Error).message || 'Could not open the file in its default application.');
  }
  return true;
}

export function fileEntryMenuItems(root: string, entry: FileEntry, open?: () => unknown): FileMenuItem[] {
  const manager = window.api.platform === 'darwin' ? 'Finder' : window.api.platform === 'win32' ? 'Explorer' : 'File Manager';
  const trash = window.api.platform === 'win32' ? 'Recycle Bin' : 'Trash';
  const run = (action: string) => async () => {
    try {
      let name: string | null | undefined;
      if (action === 'rename' || action === 'trash') {
        // Only index.html has an explorer (the hook is set there): another window has nothing to refuse.
        if (viewerPageHooks.canManageBrowserEntry && !viewerPageHooks.canManageBrowserEntry(root, entry.relativePath)) {
          alertOnTarget('Resolve or close the open diff for this item before changing it.');
          return;
        }
      }
      if (action === 'rename') {
        name = await showPromptDialog({ title: 'Rename ' + entry.name, label: 'Name', value: entry.name, confirm: 'Rename' });
        if (!name || name === entry.name) return;
      }
      const result = await window.api.manageProjectEntry(root, entry.relativePath, action, name) as ManageResult | null | undefined;
      if (!result?.ok) { alertOnTarget(result?.error || 'Could not complete the file action.'); return; }
      if (result.cancelled || (action !== 'rename' && action !== 'trash')) return;
      if (viewerPageHooks.applyProjectFileAction) await viewerPageHooks.applyProjectFileAction(result as never);
      if (viewerPageHooks.applyBrowserFileAction) await viewerPageHooks.applyBrowserFileAction(result as never);
    } catch (err) {
      alertOnTarget((err as Error).message || 'Could not complete the file action.');
    }
  };
  return [
    { head: entry.name },
    entry.type === 'directory'
      ? { label: 'Open folder', icon: ICONS.folderOpen(14), onClick: run('open-folder') }
      : { label: entry.viewable ? 'Open in editor / preview' : 'Open in default application', icon: entry.viewable ? PICONS.file(14) : ICONS.fileOutput(14), disabled: entry.type !== 'file', onClick: open },
    { label: 'Reveal in ' + manager, icon: ICONS.folderOpen(14), onClick: run('reveal') },
    { sep: true },
    { label: 'Copy path', onClick: () => window.api.writeClipboard(projectEntryPath(root, entry.relativePath)) },
    { label: 'Copy relative path', onClick: () => window.api.writeClipboard(entry.relativePath) },
    { sep: true },
    { label: 'Rename…', icon: PICONS.pencil(14), onClick: run('rename') },
    { label: 'Move to ' + trash + '…', icon: PICONS.trash(14), danger: true, onClick: run('trash') },
  ];
}

export function bindFileEntryMenu(row: HTMLElement, root: string, entry: FileEntry, open?: () => unknown): void {
  row.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    showContextMenu(fileEntryMenuItems(root, entry, open), { x: event.clientX, y: event.clientY });
  });
  row.addEventListener('keydown', event => {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    event.stopPropagation();
    showContextMenu(fileEntryMenuItems(root, entry, open), { anchor: row });
  });
}

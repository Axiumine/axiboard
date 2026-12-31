// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The explorer's menus: a row's (or the empty tree's) context menu, "Open With…" (on macOS the
// editor, the default application, or one picked) and the selection part of the "•••" menu.
import * as FileSelection from '../../../../shared/src/file-selection';
import { alertOnTarget } from '../../ui/overlay-target';
import { FICONS } from '../files-common/icons';
import { filesKeyHint, isMacPlatform } from '../files-common/keys';
import { recentOpenWithApps } from '../files-common/open-with';
import type { FilesProject as Project } from '../files-common/paths';
import { projectEntryPath } from '../viewer/file-actions';
import { compareProjectFiles, explorerClip, explorerDuplicate, explorerManage, explorerNewEntry, explorerPaste, explorerTrashPicked, openWithApp, openWithDefaultApp, targetFolder } from './files-actions';
import { chatMenuItems } from './files-chat';
import { openFileInProjectEditor } from './files-editors';
import { env } from './files-env';
import { refreshPicks } from './files-rows';
import { openFileToSide } from './files-side';
import { kept } from './files-store';
import { showMenu } from './files-tab-state';
import type { DirEntry, FilesState, MenuItemSpec } from './files-tab-state';
import { openTimeline } from './files-timeline';
import { renderFileTree } from './files-tree';
import type { ExplorerTarget } from './files-tree';
import { openWhoChanged, WHO_CHANGED } from '../checks/who-changed';

/** Select all the rows in sight, none of them, or the others. */
function markItems(state: FilesState, list: () => HTMLElement | null): MenuItemSpec[] {
  const count = state.picked.size;
  const set = (picked: Set<string>) => {
    state.picked = picked;
    const el = list();
    if (el) refreshPicks(el, state);
  };
  return [
    {
      label: 'Select All',
      onClick: () => {
        set(FileSelection.selectAll(state.visibleRels));
      },
    },
    {
      label: 'Deselect All',
      disabled: !count,
      onClick: () => {
        set(new Set());
      },
    },
    {
      label: 'Invert Selection',
      onClick: () => {
        set(FileSelection.invertSelection(state.visibleRels, state.picked));
      },
    },
  ];
}

/** The selection part of the "•••" menu. */
export function explorerSelectionItems(project: Project, root: string, body: ParentNode, state: FilesState): MenuItemSpec[] {
  const list = () => body.querySelector<HTMLElement>('#ws-files-list');
  const rerender = async () => {
    const el = list();
    if (el) await renderFileTree(project, el, state);
  };
  if (!state.selecting) {
    return [
      {
        label: 'Enable Selection',
        icon: FICONS.select(14),
        onClick: async () => {
          state.selecting = true;
          await rerender();
        },
      },
    ];
  }
  const count = state.picked.size;
  return [
    { head: `${count} selected` },
    ...markItems(state, list),
    { sep: true },
    {
      label: count ? `Delete ${count} Selected…` : 'Delete Selected…',
      icon: env.PICONS.trash(14),
      danger: true,
      disabled: !count,
      onClick: () => explorerTrashPicked(project, root, state, list),
    },
    { sep: true },
    {
      label: 'Cancel Selection',
      icon: env.PICONS.x(13),
      onClick: async () => {
        state.selecting = false;
        state.picked = new Set();
        await rerender();
      },
    },
  ];
}

export function openWithItems(project: Project, root: string, entry: DirEntry): MenuItemSpec[] {
  const rel = entry.relativePath;
  const items: MenuItemSpec[] = [
    { label: 'Axiboard Editor', icon: env.PICONS.file(14), disabled: !entry.viewable, hint: entry.viewable ? '' : 'no preview', onClick: () => openFileInProjectEditor(project, rel, { root }) },
    { label: 'Default Application', icon: env.ICONS.fileOutput(14), onClick: () => openWithDefaultApp(root, rel) },
  ];
  if (isMacPlatform()) {
    const recent = recentOpenWithApps();
    if (recent.length) items.push({ sep: true }, ...recent.map((app) => ({ label: app.name, onClick: () => openWithApp(root, rel, app.path) })));
    items.push({ sep: true }, { label: 'Other Application…', onClick: () => openWithApp(root, rel, null) });
  }
  return items;
}

/** A folder's (or the tree's own): what is made in it, and searched in it. */
function folderItems(project: Project, root: string, rel: string): MenuItemSpec[] {
  return [
    { label: 'New File…', icon: FICONS.newFile(14), onClick: () => explorerNewEntry(project, root, rel, 'file') },
    { label: 'New Folder…', icon: FICONS.newFolder(14), onClick: () => explorerNewEntry(project, root, rel, 'folder') },
    { sep: true },
    {
      label: 'Find in Folder…',
      icon: env.PICONS.search(14),
      hint: filesKeyHint('⌥⇧F', 'Shift+Alt+F'),
      onClick: () => {
        env.openFilesSearch(project, { root, include: rel });
      },
    },
    { sep: true },
  ];
}

function fileItems(project: Project, root: string, file: DirEntry): MenuItemSpec[] {
  const rel = file.relativePath;
  return [
    { label: 'Open to the Side', icon: FICONS.side(14), hint: filesKeyHint('⌃↩', 'Ctrl+Enter'), disabled: file.type !== 'file' || !file.viewable, onClick: () => openFileToSide(project, root, rel) },
    { label: 'Open With…', icon: env.ICONS.fileOutput(14), disabled: file.type !== 'file', submenu: file.type === 'file' ? openWithItems(project, root, file) : null },
    { label: WHO_CHANGED, icon: env.PICONS.clock(14), disabled: file.type !== 'file', onClick: () => openWhoChanged(projectEntryPath(root, rel)) },
  ];
}

function fileManagerName(): string {
  if (isMacPlatform()) return 'Finder';
  return window.api.platform === 'win32' ? 'Explorer' : 'File Manager';
}

/** The item in the file manager and in a terminal. */
function placeItems({ project, root, entry }: ExplorerTarget): MenuItemSpec[] {
  const manager = fileManagerName();
  return [
    entry
      ? { label: `Reveal in ${manager}`, icon: env.ICONS.folderOpen(14), hint: filesKeyHint('⌥⌘R', 'Shift+Alt+R'), onClick: () => explorerManage(project, root, entry, 'reveal') }
      : {
          label: `Open in ${manager}`,
          icon: env.ICONS.folderOpen(14),
          onClick: async () => {
            const r = await window.api.openPath(root);
            if (r?.error) alertOnTarget(r.error);
          },
        },
    { label: 'Open in Integrated Terminal', icon: env.PICONS.terminal(14), onClick: () => env.launchTerminalSession({ ...env.launchTargetFor(project), projectPath: projectEntryPath(root, targetFolder(entry)) }) },
    { sep: true },
  ];
}

function compareItems(project: Project, root: string, entry: DirEntry): MenuItemSpec[] {
  const rel = entry.relativePath;
  const source = kept.compareSource;
  const items: MenuItemSpec[] = [
    {
      label: 'Select for Compare',
      icon: FICONS.compare(14),
      onClick: () => {
        kept.compareSource = { root, rel, name: entry.name };
      },
    },
  ];
  if (source && !(source.root === root && source.rel === rel)) {
    items.push({ label: 'Compare with Selected', hint: source.name, onClick: () => compareProjectFiles(project, source, { root, rel, name: entry.name }) });
  }
  items.push({ sep: true });
  return items;
}

/** A row's own: chats, the Timeline, the code graph, Cut and Copy. */
function entryItems(project: Project, root: string, entry: DirEntry): MenuItemSpec[] {
  const items: MenuItemSpec[] = [...chatMenuItems(project, root, entry), { sep: true }];
  items.push({ label: 'Open Timeline', icon: env.PICONS.clock(14), onClick: () => openTimeline(project, root, entry) });
  // The file's functions, classes and routes in the code graph (views/knowledge/links.tsx).
  if (entry.type !== 'directory' && env.knIsAttached(project, root)) {
    items.push({
      label: 'Symbols in Node Knowledge',
      icon: env.PICONS.search(14),
      onClick: () => {
        env.knOpenFileSymbols(project, root, entry.relativePath);
      },
    });
  }
  items.push(
    { sep: true },
    {
      label: 'Cut',
      icon: FICONS.cut(14),
      hint: filesKeyHint('⌘X', 'Ctrl+X'),
      onClick: () => {
        explorerClip(project, root, entry, 'cut');
      },
    },
    {
      label: 'Copy',
      icon: FICONS.copy(14),
      hint: filesKeyHint('⌘C', 'Ctrl+C'),
      onClick: () => {
        explorerClip(project, root, entry, 'copy');
      },
    },
  );
  return items;
}

function pasteItems({ project, root, entry }: ExplorerTarget): MenuItemSpec[] {
  const rel = entry?.relativePath || '';
  return [
    { label: 'Paste', icon: FICONS.paste(14), hint: kept.clipboard ? filesKeyHint('⌘V', 'Ctrl+V') : '', disabled: !kept.clipboard, onClick: () => explorerPaste(project, root, entry) },
    { sep: true },
    { label: 'Copy Path', hint: filesKeyHint('⌥⌘C', 'Shift+Alt+C'), onClick: () => window.api.writeClipboard(projectEntryPath(root, rel)) },
  ];
}

function changeItems(project: Project, root: string, entry: DirEntry): MenuItemSpec[] {
  return [
    { label: 'Copy Relative Path', hint: filesKeyHint('⌥⇧⌘C', 'Ctrl+Shift+Alt+C'), onClick: () => window.api.writeClipboard(entry.relativePath) },
    { sep: true },
    { label: 'Rename…', icon: env.PICONS.pencil(14), hint: filesKeyHint('↩', 'F2'), onClick: () => explorerManage(project, root, entry, 'rename') },
    { label: 'Delete', icon: env.PICONS.trash(14), hint: filesKeyHint('⌘⌫', 'Delete'), danger: true, onClick: () => explorerManage(project, root, entry, 'trash') },
    { sep: true },
    { label: 'Duplicate', icon: FICONS.copy(14), onClick: () => explorerDuplicate(project, root, entry) },
  ];
}

/** The menu's head, and what a folder or a file has of its own. */
function leadItems({ project, root, entry }: ExplorerTarget): MenuItemSpec[] {
  if (!entry) return [{ head: env.pathBasename(root) }, ...folderItems(project, root, '')];
  const own = entry.type === 'directory' ? folderItems(project, root, entry.relativePath) : fileItems(project, root, entry);
  return [{ head: entry.name }, ...own];
}

export function explorerMenuItems(project: Project, root: string, entry: DirEntry | null): MenuItemSpec[] {
  const target: ExplorerTarget = { project, root, entry };
  const items: MenuItemSpec[] = [...leadItems(target), ...placeItems(target)];
  if (entry && entry.type !== 'directory') items.push(...compareItems(project, root, entry));
  if (entry) items.push(...entryItems(project, root, entry));
  items.push(...pasteItems(target));
  if (entry) items.push(...changeItems(project, root, entry));
  return items;
}

/** A right click on a row. */
export function showRowMenu({ project, root, entry }: ExplorerTarget, at: { x: number; y: number }): void {
  showMenu(explorerMenuItems(project, root, entry), at);
}

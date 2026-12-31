// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The context menus of the Files tab: a project's group, a file's row, several
// rows selected.
import { pinnedShownStep } from './files-list';
import type { FileEntry } from './files-list';
import type { ProjectGroup, RowKind } from './FilesList';
import type { MenuItem } from './page';
import { openWhoChanged, WHO_CHANGED } from '../checks/who-changed';

const SVG_OPEN = '<svg width="SIZE" height="SIZE" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
const filesIcon = (paths: string, size: number): string => `${SVG_OPEN.replaceAll('SIZE', String(size))}${paths}</svg>`;
export const FILES_ICONS = {
  x: (s = 14): string => filesIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', s),
  up: (s = 14): string => filesIcon('<path d="m18 15-6-6-6 6"/>', s),
  down: (s = 14): string => filesIcon('<path d="m6 9 6 6 6-6"/>', s),
  here: (s = 14): string => filesIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>', s),
};

/** The app's icons the menus take from the page. */
export interface MenuIcons {
  star: (on: boolean) => string;
  popOut: () => string;
  folderOpen: () => string;
}

/** Move up and Move down, among the pinned ones shown. */
function moveItems(all: string[], shown: string[], key: string, move: (to: number | null) => unknown): MenuItem[] {
  const up = pinnedShownStep(all, shown, key, -1);
  const down = pinnedShownStep(all, shown, key, 1);
  return [
    { label: 'Move up', icon: FILES_ICONS.up(14), disabled: up === null, onClick: () => move(up) },
    { label: 'Move down', icon: FILES_ICONS.down(14), disabled: down === null, onClick: () => move(down) },
  ];
}

export interface ProjectMenuContext {
  icons: MenuIcons;
  pinnedProjects: string[];
  togglePinned: (key: string, pinned: boolean) => unknown;
  move: (key: string, to: number | null) => unknown;
}

export function projectMenu({ key, pinned, shownPinned }: ProjectGroup, { icons, pinnedProjects, togglePinned, move }: ProjectMenuContext): MenuItem[] {
  const items: MenuItem[] = [{ label: pinned ? 'Unpin project' : 'Pin project to the top', icon: icons.star(!pinned), onClick: () => togglePinned(key, !pinned) }];
  if (pinned) items.push(...moveItems(pinnedProjects, shownPinned, key, (to) => move(key, to)));
  return items;
}

export interface FileMenuContext {
  icons: MenuIcons;
  platform: string;
  /** The pinned files, in their order. */
  pinnedPaths: () => string[];
  openHere: (filePath: string) => unknown;
  openInWindow: (filePath: string) => unknown;
  /** Looks a file that did not answer up again, and calls `then` once it answers. */
  whenReached: (filePath: string, then: () => unknown) => unknown;
  togglePinned: (filePath: string, pinned: boolean) => unknown;
  movePinned: (filePath: string, to: number | null) => unknown;
  reveal: (filePath: string) => unknown;
  close: (filePath: string) => unknown;
  removeFromList: (filePath: string) => unknown;
}

function revealLabel(platform: string): string {
  if (platform === 'darwin') return 'Reveal in Finder';
  return platform === 'win32' ? 'Show in Explorer' : 'Show in folder';
}

/** Open, Open in a window and the pin. */
function openItems(file: FileEntry, { pinned, missing }: RowKind & { missing: boolean }, menu: FileMenuContext): MenuItem[] {
  // One that did not answer is looked up again first: opened as it is, it could hang the app.
  const gone = missing && !file.unreachable;
  const opens = (open: (filePath: string) => unknown) => (): unknown => (file.unreachable ? menu.whenReached(file.filePath, () => open(file.filePath)) : open(file.filePath));
  return [
    { label: 'Open here', icon: FILES_ICONS.here(14), disabled: gone, onClick: opens(menu.openHere) },
    { label: 'Open in new window', icon: menu.icons.popOut(), disabled: gone, onClick: opens(menu.openInWindow) },
    { sep: true },
    { label: pinned ? 'Unpin' : 'Pin to the top', icon: menu.icons.star(!pinned), onClick: () => menu.togglePinned(file.filePath, !pinned) },
  ];
}

export function fileMenu(file: FileEntry, kind: RowKind & { missing: boolean }, menu: FileMenuContext): MenuItem[] {
  const { opened, pinned, missing, listed, pins } = kind;
  const items = openItems(file, kind, menu);
  if (pinned && pins) items.push(...moveItems(menu.pinnedPaths(), pins.paths, file.filePath, (to) => menu.movePinned(file.filePath, to)));
  items.push({ sep: true }, { label: revealLabel(menu.platform), icon: menu.icons.folderOpen(), disabled: missing, onClick: () => menu.reveal(file.filePath) });
  items.push({ label: WHO_CHANGED, onClick: () => openWhoChanged(file.filePath) });
  if (listed) items.push({ label: 'Close', icon: FILES_ICONS.x(14), onClick: () => menu.close(file.filePath) });
  else if (opened) items.push({ label: 'Remove from list', icon: FILES_ICONS.x(14), danger: true, onClick: () => menu.removeFromList(file.filePath) });
  return items;
}

export interface SelectionMenuContext {
  icons: MenuIcons;
  open: (target: 'here' | 'window') => unknown;
  clear: () => void;
}

export function selectionMenu(count: number, { icons, open, clear }: SelectionMenuContext): MenuItem[] {
  return [{ label: `Open ${count} files here`, icon: FILES_ICONS.here(14), onClick: () => open('here') }, { label: `Open ${count} files in new windows`, icon: icons.popOut(), onClick: () => open('window') }, { sep: true }, { label: 'Clear selection', icon: FILES_ICONS.x(14), onClick: clear }];
}

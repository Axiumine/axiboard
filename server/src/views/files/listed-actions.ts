// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with the rows of the Opened files list, as the desktop's menus of the list have it: pins and their order,
// closing a file's tabs, and taking a file off the list, with the desktop's questions.
import { pinnedShownStep } from '@axiboard/shared/files-sections';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import type { Preferences } from '../../ui/preferences';
import { closeTabs } from './editor-close';
import { listDrafts } from './editor-drafts';
import { changeAllTabs, EDITOR_TABS, withoutTabs, type Tab } from './editor-tabs';
import type { ListedData, ListedRow } from './listed-data';

export type FileRow = Extract<ListedRow, { file: unknown }>;
type Heading = Extract<ListedRow, { title: string }>;

export const isFileRow = (row: ListedRow): row is FileRow => 'file' in row;

/** A move one step up or down: null where it cannot be. */
export type Move = (() => Promise<unknown>) | null;

/** A pinned file moves among the pinned ones of its section. */
export function moveFile(link: Link, data: ListedData, { rows, row, step }: { rows: readonly ListedRow[]; row: FileRow; step: number }): Move {
  const section = row.key.slice(0, row.key.length - row.file.filePath.length);
  const shown = rows.filter(isFileRow).flatMap((one) => (one.pinned && one.key.startsWith(section) ? [one.file.filePath] : []));
  const all = data.opened.pinned.map(({ filePath }) => filePath);
  const to = pinnedShownStep(all, shown, row.file.filePath, step);
  return to === null ? null : () => link.computer('move-pinned-file', row.file.filePath, to);
}

/** A pinned project moves among the pinned ones in sight. */
export function moveProject(link: Link, data: ListedData, { rows, heading, step }: { rows: readonly ListedRow[]; heading: Heading; step: number }): Move {
  const { pin } = heading;
  if (!pin?.pinned) return null;
  const shown = rows.flatMap((one) => ('title' in one && one.pin?.pinned ? [one.pin.key] : []));
  const to = pinnedShownStep(data.opened.pinnedProjects, shown, pin.key, step);
  return to === null ? null : () => link.computer('move-pinned-files-project', pin.key, to);
}

/** A phone pins only what the lists hold: one listed for its tab alone is pinned as the window pins it. */
export function pinFile(link: Link, { file, pinned, elsewhere }: FileRow): Promise<unknown> {
  return elsewhere ? link.computer('set-file-pinned', file.filePath, !pinned) : act(link, 'set-file-pinned', file.filePath, !pinned);
}

export const pinProject = (link: Link, { key, pinned }: NonNullable<Heading['pin']>): Promise<unknown> => link.computer('set-files-project-pinned', key, !pinned);

export interface ListedHost {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly preferences: Preferences;
}

const nameOf = (filePath: string): string => plainText(String(filePath.split('/').pop()));

const tabsOf = (preferences: Preferences, filePath: string): Tab[] =>
  Object.values(preferences.get(EDITOR_TABS))
    .flat()
    .filter((tab) => tab.path === filePath && !tab.untitled);

/** Closes a file's tabs in every editor, after Save / Don't Save / Cancel where it has unsaved changes. False when they stay. */
async function closeEverywhere({ link, dialogs, preferences }: ListedHost, filePath: string): Promise<boolean> {
  const first = tabsOf(preferences, filePath).slice(0, 1);
  if (!first.length) return true;
  const unsaved = (await listDrafts(link)).some((draft) => draft.filePath === filePath);
  await closeTabs({ link, dialogs, handle: () => undefined, isDirty: () => unsaved, remove: (gone) => changeAllTabs(preferences, (tabs) => withoutTabs(tabs, gone)) }, first);
  return tabsOf(preferences, filePath).length === 0;
}

const takeOff = (link: Link, filePath: string): Promise<unknown> => act(link, 'remove-opened-file', filePath);

/** "Remove from list": a pinned file is unpinned too, so it asks first. */
export async function removeListed({ link, dialogs }: ListedHost, { file, pinned }: FileRow): Promise<void> {
  const text = `“${nameOf(file.filePath)}” is pinned. Are you sure you want to remove it from the list?\n\nIt is unpinned too. The file itself stays on disk.`;
  if (pinned && !(await dialogs.confirm({ title: 'Remove from list?', text, yes: 'Remove', danger: true }))) return;
  await takeOff(link, file.filePath);
}

/** "Close": its tabs, then off the list. */
export async function closeListed(host: ListedHost, row: FileRow): Promise<void> {
  if ((await closeEverywhere(host, row.file.filePath)) && row.opened) await removeListed(host, row);
}

function removalQuestion({ opened, pinned }: FileRow): string {
  if (!opened) return 'Unpin it?';
  return pinned ? 'It is pinned. Are you sure you want to remove it from the list?' : 'Remove it from the list?';
}

/** A file that is gone, chosen to be opened: the desktop offers to take it off the list, or to unpin it. */
export async function offerRemoveMissing(host: ListedHost, row: FileRow): Promise<void> {
  const { filePath } = row.file;
  const text = `${nameOf(filePath)} is no longer at\n${plainText(filePath)}\n\n${removalQuestion(row)}`;
  if (!(await host.dialogs.confirm({ title: 'The file is gone', text, yes: row.opened ? 'Remove' : 'Unpin', danger: true }))) return;
  if (row.listed && !(await closeEverywhere(host, filePath))) return;
  await (row.opened ? takeOff(host.link, filePath) : pinFile(host.link, row));
}

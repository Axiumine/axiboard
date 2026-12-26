// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab (files-tab.tsx) keeps, and the small readings and calls its modules share.
import type { FileEntryAnswer, FileReadAnswer } from '../../../common/ipc/types';
import { messageIn } from '../../../common/unknown-values';
import { showContextMenu } from '../../ui/context-menu';
import { isFocusable } from '../../ui/event-target';
import { filesRootFor } from '../files-common/paths';
import type { FilesProject } from '../files-common/paths';
import type { EditorTabData } from '../viewer/editor-tab-data';
import type { EditorTabPanel, EditorTabs as EditorTabsClass } from '../viewer/editor-tabs';
import type { ViewerPanel as ViewerPanelClass } from '../viewer/viewer-panel';
import type { DirEntry, FilesState, FilesUi, TimelineData, TimelineEntry, TimelineItem } from './files-ui-types';

export interface ViewLike { destroy?: () => void }
export type { DirEntry, FilesState, FilesUi, TimelineData, TimelineEntry, TimelineItem };

/** The editor of a project's Files tab. */
export interface ProjectEditor {
  id: string;
  host: HTMLElement;
  tabs: EditorTabsClass;
  readonly panel: ViewerPanelClass | null;
  readonly root: string | null;
  readonly rel: string | null;
  request?: number;
}
export interface SideEditor { host: HTMLElement; panel: ViewerPanelClass; projectId: string | null; root: string | null; rel: string | null }
export interface DiffView { projectId: string; el: HTMLElement; view: ViewLike | null | undefined }
export interface Clip { mode: 'copy' | 'cut'; root: string; rel: string; name: string; isDir: boolean }
export interface CompareSource { root: string; rel: string; name: string }
export type ReadResult = FileReadAnswer;
export type ActionResult = FileEntryAnswer;
/** Where a saved text goes, and the viewer that shows it. */
export type SaveTarget = Pick<EditorTabData, 'root' | 'rel'> & { projectId?: string | null; panel: Pick<EditorTabPanel, 'open'> | null };
/** A tab's panel is the viewer `createPanel` made it. */
const isViewer = (panel: EditorTabPanel | null | undefined): panel is ViewerPanelClass => !!panel;
export const viewerOf = (panel: EditorTabPanel | null | undefined): ViewerPanelClass | null => (isViewer(panel) ? panel : null);
/** A call to main that threw, as the answer of one that failed. */
export const callFailed = (err: unknown) => ({ ok: false as const, error: messageIn(err) ?? '' });
/** A call to main: its answer, or the failure when it throws. */
export async function asked<T>(call: () => Promise<T>): Promise<T | ReturnType<typeof callFailed> | null | undefined> {
  try { return await call(); } catch (err) { return callFailed(err); }
}
export const isText = (value: string | null | undefined): value is string => !!value;
export interface MenuItemSpec { label?: string; icon?: string; hint?: string; danger?: boolean; disabled?: boolean; sep?: boolean; head?: string; submenu?: MenuItemSpec[] | null; onClick?: () => unknown }

/** `item` with a part that may be missing, set as it is: what is missing stays undefined. */
export function menuItem(item: MenuItemSpec, part: { head: string | undefined } | { onClick: (() => unknown) | undefined }): MenuItemSpec {
  return Object.assign(item, part);
}

/** The app's menu, given items made here (a null submenu is none, as a missing one). */
export function showMenu(items: MenuItemSpec[], at: { x?: number; y?: number; anchor?: Element | null }): void {
  showContextMenu(items, at);
}

export function focusElement(element: Element | null | undefined): void {
  if (element && isFocusable(element)) element.focus();
}

/** The data of a tab opened for a file in one of a project's folders; none for a file outside them. */
export function folderTabData(project: FilesProject | null | undefined, filePath: string): EditorTabData {
  const root = project ? filesRootFor(project, filePath) : null;
  if (!project || !root) return {};
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  return { projectId: project.id, root, rel: filePath.slice(root.length + 1).split(sep).join('/') };
}

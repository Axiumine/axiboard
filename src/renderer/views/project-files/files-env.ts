// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab reads of the rest of the page. files-tab.tsx fills it in with the imports
// (`bindFilesEnv`), and the tab's other modules read `env` when used: so none of them imports
// anything that leads back to the tab (an import cycle), and a test that replaces an entry of
// `filesEnv` is heard by all of them.
import type { ICONS, PICONS } from '../../ui/icons';
import type { FilesProject, FilesRoot } from '../files-common/paths';
import type { GgState } from '../git-graph/types';
import type { EditorTabs as EditorTabsClass } from '../viewer/editor-tabs';
import type { FileActionChange } from '../viewer/file-actions';
import type { ViewerPanel as ViewerPanelClass } from '../viewer/viewer-panel';
import type { FileListActions } from './file-list-events';
import type { FilesUi, ViewLike } from './files-tab-state';
import type { SearchOptions } from './search';

export interface SessionRow {
  sessionId: string;
  runtime?: string;
  projectPath?: string;
  type?: string;
  modified?: string;
}
interface LaunchTarget {
  projectPath: string;
}

/** What the tab uses of the rest of the page; `filesEnv` has the imports, a test's world replaces entries. */
export interface FilesEnv {
  readonly projectsUi: { filesByProject?: Record<string, FilesUi>; files: Map<string, unknown> };
  readonly projectViewer: HTMLElement | null | undefined;
  readonly PICONS: typeof PICONS;
  readonly ICONS: typeof ICONS;
  /** The project window's info; null in the main window (and in a session window). */
  projectWindow(): { projectId: string; tab?: string } | null | undefined;
  sessionWindow(): unknown;
  readonly cachedProjectTreeAll: { projects?: { id: string }[] } | null | undefined;
  readonly activePtyIds: Set<string> | undefined;
  readonly activeTab: string;
  readonly LAUNCH_CLIS: readonly string[];
  readonly EditorTabs: typeof EditorTabsClass;
  readonly ViewerPanel: typeof ViewerPanelClass;
  selectedProject(): FilesProject | null | undefined;
  findTreeProject(id: string | undefined | null): FilesProject | null | undefined;
  pathBasename(path: string): string;
  // files-common/paths.ts and the tree's own events, which reach the project helpers.
  filesRoots(project: FilesProject): FilesRoot[];
  filesRootFor(project: FilesProject, path: string): string | null;
  relativeIn(root: string, path: string): string;
  parentRelative(rel: string): string;
  bindFileList(list: HTMLElement, actions: FileListActions): void;
  fileKey(project: FilesProject, name: string): string;
  renderPlanMeta(project: FilesProject): void;
  renderOverview(): void;
  showProjectTab(project: FilesProject, tab: string): void;
  selectProject(id: string, options?: { tab?: string }): void;
  setProjectGitView(project: FilesProject, view: string): void;
  launchTargetFor(project: FilesProject): LaunchTarget;
  projectSessionsAll(project: FilesProject): SessionRow[];
  sessionTitle(session: SessionRow): string;
  cliIcon(session: SessionRow, size?: number): string;
  sessionEventTime(session: SessionRow): number;
  openSession(session: SessionRow): unknown;
  launchTerminalSession(target: LaunchTarget): unknown;
  resolveDefaultSessionOptions(target: LaunchTarget): Promise<Record<string, unknown>>;
  launchNewSession(target: LaunchTarget, options: Record<string, unknown>): Promise<string | undefined>;
  openFileInWindow(filePath: string): void;
  shellEscape(path: string): string;
  harnessLabel(id: string): string;
  harnessIcon(id: string, size?: number, cls?: string): string;
  cliIconClass(id: string): string;
  fileIconHtml(name: string, options?: { dir?: boolean; open?: boolean }): string;
  flushViewerDrafts(): unknown;
  knIsAttached(project: FilesProject, root: string): boolean;
  knOpenFileSymbols(project: FilesProject, root: string, rel: string): void;
  gitGraphState(projectId: string): GgState;
  gitGraphSaveUiPrefs(projectId: string, state: GgState): void;
  gitGraphFocusPending(project: FilesProject, state: GgState, body: HTMLElement): void;
  createUnifiedMergeViewer(host: HTMLElement, before: string, after: string, options: { filename: string } & Record<string, unknown>): ViewLike | null | undefined;
  createReadOnlyViewer(host: HTMLElement, content: string, filename: string): ViewLike | null | undefined;
  applyFilesViewFileAction(change: FileActionChange): unknown;
  applyBrowserFileAction(change: FileActionChange): unknown;
  canManageBrowserEntry(root: string, rel: string): boolean;
  openFilesSearch(project: FilesProject, options: { root: string; include: string; find?: Partial<SearchOptions> }): void;
  focusFilesSearch(body: HTMLElement): void;
  filesSearchHeadHandlers(project: FilesProject, root: string, body: HTMLElement): Record<string, () => unknown>;
  renderFilesSearch(project: FilesProject, root: string, element: HTMLElement | null): void;
}

export let env: FilesEnv;

export function bindFilesEnv(page: FilesEnv): void {
  env = page;
}

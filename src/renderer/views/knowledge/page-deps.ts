// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge tab calls outside its own folder: the project page's selection, tabs and
// Files tab, the launch helpers and the form dialog, imported from the modules that define them.
// The modules of this folder call them as pageDeps.X(...), looked up when used (the views import
// each other in a cycle), so a test can stand in for one (testing/golden/r9 and the unit tests
// point a key at the stub they have, and put it back).
//
// launchNewSession is app/shell/open-session.ts's, through the chain of its wrappers (a project
// window or a session window wraps it: app/shell/replaceable.ts).
import { launchNewSession } from '../../app/shell/open-session';
import { openFormDialog } from '../../ui/form-dialog';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { projectEditors, filesEnv, filesState, filesUi, openFileInProjectEditor } from '../project-files/files-tab';
import { showProjectTab } from '../project-page/routing';
import { flashSaved } from '../project-page/settings';
import { projectViewerEl } from '../project-page/shell-state';
import { projectHelpers } from '../projects/helpers-island';
import { attachFolderAsk } from '../projects/menus-items';

/** A project as the callee takes it: these modules keep their own loose types. */
type Loose = never;

/** A page value (an object, not a function) read when used: the tests' seam takes the object a test put on its page. */
const value = <T>(get: () => T): (() => T) & { isValue: true } => Object.assign(get, { isValue: true as const });

export interface KnPageDeps {
  launchNewSession(target: unknown, options: Record<string, unknown>): unknown;
  /** #project-viewer: the element the selected project's page is drawn in. */
  projectViewer(): HTMLElement | null;
  /** The editor of each project's Files tab, by project id. */
  projectEditors(): Map<string, unknown>;
  selectedProject(): { id?: string } | null | undefined;
  findTreeProject(projectId: string): unknown;
  projectTab(project: unknown): unknown;
  showProjectTab(project: unknown, tab: string): unknown;
  launchTargetFor(project: unknown, track?: unknown): unknown;
  resolveDefaultSessionOptions(target: unknown): Promise<Record<string, unknown>>;
  attachFolderAsk(project: unknown): unknown;
  filesUi(project: unknown): { root?: string } | null | undefined;
  filesState(project: unknown, root: string): { selected?: string } | null | undefined;
  openFileInProjectEditor(project: unknown, rel: string, options: { root: string }): unknown;
  /** The Files tab's Search view over a folder, with what to find. */
  openFilesSearch(project: unknown, options: Parameters<typeof filesEnv.openFilesSearch>[1]): void;
  gitGraphOpenDialog(options: Parameters<typeof openFormDialog>[0]): ReturnType<typeof openFormDialog>;
  flashSaved(el: HTMLElement | null | undefined): unknown;
}

export const pageDeps: KnPageDeps = {
  launchNewSession: (target, options) => launchNewSession(target as never, options as never),
  projectViewer: value(() => projectViewerEl()),
  projectEditors: value((): Map<string, unknown> => projectEditors),
  selectedProject: () => projectHelpers().selectedProject(),
  findTreeProject: (projectId) => projectHelpers().findTreeProject(projectId),
  projectTab: (project) => projectHelpers().projectTab(project as Loose),
  showProjectTab: (project, tab) => showProjectTab(project as Loose, tab),
  launchTargetFor: (project, track) => projectHelpers().launchTargetFor(project as Loose, track as Loose),
  resolveDefaultSessionOptions: (target) => resolveDefaultSessionOptions(target as Loose) as Promise<Record<string, unknown>>,
  attachFolderAsk: (project) => attachFolderAsk(project as Loose),
  filesUi: (project) => filesUi(project as Loose) as unknown as { root?: string },
  filesState: (project, root) => filesState(project as Loose, root) as unknown as { selected?: string },
  openFileInProjectEditor: (project, rel, options) => openFileInProjectEditor(project as Loose, rel, options),
  openFilesSearch: (project, options) => { filesEnv.openFilesSearch(project as Loose, options); },
  // The form dialog under the name the pages call it (git-graph/dialogs gitGraphOpenDialog).
  gitGraphOpenDialog: (options) => openFormDialog(options),
  flashSaved: (el) => flashSaved(el),
};

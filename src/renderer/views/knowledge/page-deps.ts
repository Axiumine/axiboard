// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge tab calls outside its own folder: the project page's selection, tabs and
// Files tab, the launch helpers and the form dialog, imported from the modules that define them.
// The modules of this folder call them as pageDeps.X(...), looked up when used, so a test can
// stand in for one (testing/golden/r9 and the unit tests point a key at the stub they have, and
// put it back).
//
// launchNewSession is app/shell/open-session.ts's, through the chain of its wrappers (a project
// window or a session window wraps it: app/shell/replaceable.ts).
import { launchNewSession } from '../../app/shell/open-session';
import type { LaunchProject } from '../../app/shell/launch-record';
import { openFormDialog } from '../../ui/form-dialog';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { projectEditors, filesState, filesUi, openFileInProjectEditor } from '../project-files/files-tab';
import { filesEnv } from '../project-files/files-tab-env';
import { showProjectTab } from '../project-page/routing';
import { flashSaved } from '../project-page/settings';
import { projectViewerEl } from '../project-page/shell-state';
import type { ShellProject } from '../project-page/shell-state';
import { projectHelpers } from '../projects/helpers-island';
import { attachFolderAsk } from '../projects/menus-items';
import type { LaunchTarget, PProject, PTrack } from '../projects/types';
import type { FilesProject } from '../files-common/paths';
import type { FilesState } from '../project-files/files-ui-types';
import type { KnProject } from './state';

/**
 * The tab's project row as a callee takes it: the same object of the projects page, which these modules type with
 * fewer fields (a method's parameter is not held to the caller's type).
 */
type Row<T> = KnProject & T;

/** What is used of the editor of a project's Files tab. */
export interface KnEditor {
  root?: string | null;
  rel?: string | null;
  panel?: { editorView?: unknown; selectRange(line: number, from: number, to: number): void } | null;
}

/** A page value (an object, not a function) read when used: the tests' seam takes the object a test put on its page. */
const value = <T>(get: () => T): (() => T) & { isValue: true } => Object.assign(get, { isValue: true as const });

export interface KnPageDeps {
  launchNewSession(target: LaunchProject, options: Record<string, unknown>): unknown;
  /** #project-viewer: the element the selected project's page is drawn in. */
  projectViewer(): HTMLElement | null;
  /** The editor of each project's Files tab, by project id. */
  projectEditors(): Map<string, KnEditor>;
  selectedProject(): KnProject | null | undefined;
  findTreeProject(projectId: string): KnProject | null | undefined;
  projectTab(project: KnProject): unknown;
  showProjectTab(project: KnProject, tab: string): unknown;
  launchTargetFor(project: KnProject, track?: PTrack | null): LaunchTarget;
  resolveDefaultSessionOptions(target: LaunchTarget): Promise<Record<string, unknown>>;
  attachFolderAsk(project: KnProject): unknown;
  filesUi(project: KnProject): { root?: string } | null | undefined;
  filesState(project: KnProject, root: string): Partial<Pick<FilesState, 'selected'>> | null | undefined;
  openFileInProjectEditor(project: KnProject, rel: string, options: { root: string }): unknown;
  /** The Files tab's Search view over a folder, with what to find. */
  openFilesSearch(project: KnProject, options: Parameters<typeof filesEnv.openFilesSearch>[1]): void;
  gitGraphOpenDialog(options: Parameters<typeof openFormDialog>[0]): ReturnType<typeof openFormDialog>;
  flashSaved(el: HTMLElement | null | undefined): unknown;
}

export const pageDeps: KnPageDeps = {
  launchNewSession: (target, options) => launchNewSession(target, options),
  projectViewer: value(() => projectViewerEl()),
  projectEditors: value((): Map<string, KnEditor> => projectEditors),
  selectedProject: () => projectHelpers().selectedProject(),
  findTreeProject: (projectId) => projectHelpers().findTreeProject(projectId),
  projectTab: (project) => projectHelpers().projectTab(project),
  showProjectTab: (project: Row<ShellProject>, tab) => showProjectTab(project, tab),
  launchTargetFor: (project: Row<PProject>, track) => projectHelpers().launchTargetFor(project, track),
  resolveDefaultSessionOptions: (target) => resolveDefaultSessionOptions(target),
  attachFolderAsk: (project: Row<PProject>) => attachFolderAsk(project),
  filesUi: (project: Row<FilesProject>) => filesUi(project),
  filesState: (project: Row<FilesProject>, root) => filesState(project, root),
  openFileInProjectEditor: (project: Row<FilesProject>, rel, options) => openFileInProjectEditor(project, rel, options),
  openFilesSearch: (project: Row<FilesProject>, options) => {
    filesEnv.openFilesSearch(project, options);
  },
  // The form dialog under the name the pages call it (git-graph/dialogs gitGraphOpenDialog).
  gitGraphOpenDialog: (options) => openFormDialog(options),
  flashSaved: (el) => flashSaved(el),
};

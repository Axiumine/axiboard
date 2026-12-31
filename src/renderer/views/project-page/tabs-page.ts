// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the second half of the project page shell (Plan and Todos, Settings, Move
// popover) reads and calls of the rest of the page, typed here, in one place, in the style of
// shell-page.ts, whose `call` and `maybe` it extends. Since R23e each one is an import of the module
// that defines it, called when it is used (see shell-page.ts); the old by-name version is the double
// testing/page-doubles/project-page-tabs-page.ts, used by the classic test bundles.
import { app, sessionMap } from '../../app/shell/state';
import { loadProjects } from '../../app/shell/projects';
import * as ProjectIconModule from '../../../common/project-icon';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { filesState, filesUi } from '../project-files/files-tab';
import { renderProjectLanguageServers } from '../project-env/project-lsp-settings';
import { sessionMoveItems } from '../projects/menus-items';
import { refreshProjectCounts } from '../projects/drawers-render';
import { treeCopiesOf } from '../projects/order-drag';
import { projectHelpers } from '../projects/helpers-island';
import { projectFlows } from '../project-flows/island';
import { shortProjectPath } from '../../ui/utils';
import { snoozeWakeDescription } from '../../../../shared/src/snooze';
import { lazy, method } from './lazy';
import { stoppedPanel } from '../stopped-session/stopped-seam';
import type { LaunchTarget, PProject, PSession, PTrack } from '../projects/types';
import { launchNewSession as launchNewSessionChain } from '../../app/shell/open-session';
import type { MenuItem } from '../../ui/menu-model';

/** What the Files tab keeps of a project (project-files/files-tab.ts `filesUi`). */
export interface FilesUiLike {
  root: string | null;
}
/** What the Files tab keeps of one root of a project (`filesState`): the part the page reads and writes. */
export interface FilesStateLike {
  selected: string | null | undefined;
  expanded: Set<string>;
  cache: { clear(): void };
}

/** The options a launch takes (resolveDefaultSessionOptions's answer, plus what the item adds). */
export interface LaunchOptions {
  runtime?: string;
  initialPrompt?: string;
  planItem?: { file: string; itemText: string };
  [key: string]: unknown;
}

export const lexical = {
  cachedProjectTree: (): { projects?: PProject[] } | null | undefined => app.cachedProjectTree,
  cachedProjectTreeAll: (): { projects?: PProject[] } | null | undefined => app.cachedProjectTreeAll,
  /** The shell (app/shell/state.ts): the sidebar tab on screen. */
  activeTab: (): string | undefined => app.activeTab,
  /** The shell (app/shell/state.ts): every session by id. */
  sessionMap: (): Map<string, PSession> | undefined => sessionMap(),
};

/** common/project-icon.ts's API (a UMD module main uses too: its module.exports is the default export). */
interface ProjectIconApi {
  pickProjectIconFile: () => Promise<File | null | undefined>;
  makeProjectIcon: (file: File) => Promise<string>;
}
function projectIcon(): ProjectIconApi;
function projectIcon(): unknown {
  const module: { default?: unknown } = ProjectIconModule;
  return module.default ?? module;
}

/** The page's functions this half calls. */
export const more = {
  refreshProjectCounts: lazy<(projectId: string) => void>(() => refreshProjectCounts),
  loadProjects: lazy<() => unknown>(() => loadProjects),
  launchTargetFor: method<(project: PProject, track?: PTrack | null) => LaunchTarget>((...args) => projectHelpers().launchTargetFor(...args)),
  resolveDefaultSessionOptions: lazy<(target: LaunchTarget) => Promise<LaunchOptions>>(() => resolveDefaultSessionOptions),
  // The owner's chain, which the project and session windows wrap (wrapLaunchNewSession).
  launchNewSession: lazy<(target: LaunchTarget, options: LaunchOptions) => unknown>(() => launchNewSessionChain),
  // The owner's chain, which the project window wraps to relay to the main window (wrapSelectSession).
  selectSession: lazy<(session: PSession) => unknown>(() => stoppedPanel.selectSession),
  cliIcon: method<(session: PSession, size?: number) => string>((...args) => projectHelpers().cliIcon(...args)),
  sessionMoveItems: lazy<(session: PSession) => MenuItem[]>(() => sessionMoveItems),
  toggleProjectDone: method<(project: PProject) => unknown>((...args) => projectFlows().toggleProjectDone(...args)),
  wakeProject: method<(project: PProject) => unknown>((...args) => projectFlows().wakeProject(...args)),
  removeProjectFlow: method<(project: PProject) => unknown>((...args) => projectFlows().removeProjectFlow(...args)),
  toggleTrackDone: method<(project: PProject, track: PTrack, patch: (fields: Record<string, unknown>) => Promise<boolean>) => unknown>((...args) => projectFlows().toggleTrackDone(...args)),
  deleteTrackFlow: method<(project: PProject, track: PTrack) => unknown>((...args) => projectFlows().deleteTrackFlow(...args)),
  isProjectSnoozed: method<(project: PProject) => boolean>((...args) => projectFlows().isProjectSnoozed(...args)),
  snoozeWakeDescription: lazy<typeof snoozeWakeDescription>(() => snoozeWakeDescription),
  fileManagerName: method<() => string>((...args) => projectHelpers().fileManagerName(...args)),
  treeCopiesOf: lazy<(projectId: string) => Array<Record<string, unknown>>>(() => treeCopiesOf),
  // project-icon.js (src/common): a classic script, not a module of the renderer.
  pickProjectIconFile: lazy<() => Promise<File | null | undefined>>(() => projectIcon().pickProjectIconFile),
  makeProjectIcon: lazy<(file: File) => Promise<string>>(() => projectIcon().makeProjectIcon),
  filesUi: lazy<(project: PProject) => FilesUiLike>(() => filesUi),
  filesState: lazy<(project: PProject, root: string) => FilesStateLike>(() => filesState),
};

/**
 * Functions the legacy code called behind a `typeof x === 'function'` guard: the load order of the
 * classic scripts. The islands bundle of index.html (the only page that runs the project page)
 * installs all of them, so they are plain lambdas (see `maybe` of shell-page.ts).
 */
export const maybeMore = {
  renderProjectLanguageServers: (project: PProject, host: HTMLElement | null, detect: HTMLButtonElement | null): unknown => renderProjectLanguageServers(project, host, detect),
  shortProjectPath: (path: string): string => shortProjectPath(path),
};

export type { PProject, PSession, PTrack };

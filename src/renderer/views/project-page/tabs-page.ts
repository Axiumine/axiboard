// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the second half of the project page shell (Plan and Todos, side cards, Settings, Move
// popover) reads and calls of the rest of the page, typed here, in one place, in the style of
// shell-page.ts, whose `call` and `maybe` it extends. Since R23e each one is an import of the module
// that defines it, called when it is used (see shell-page.ts); the old by-name version is the double
// testing/page-doubles/project-page-tabs-page.ts, used by the classic test bundles.
import { app, sessionMap } from '../../app/shell/state';
import { loadProjects } from '../../app/shell/projects';
import * as ProjectIconModule from '../../../common/project-icon';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { selectSession } from '../stopped-session/stopped-session';
import { filesState, filesUi, FILES_LIST_TTL_MS } from '../project-files/files-tab';
import { knRenderSideCard } from '../knowledge/links';
import { renderProjectLanguageServers } from '../project-env/project-lsp-settings';
import { sessionMoveItems } from '../projects/menus-items';
import { refreshProjectCounts } from '../projects/drawers-render';
import { treeCopiesOf } from '../projects/order-drag';
import { projectHelpers } from '../projects/helpers-island';
import { projectFlows } from '../project-flows/island';
import { shortProjectPath } from '../../ui/utils';
import { parsePlan, parseTodos } from '../../../../shared/src/plan-parser';
import { snoozeWakeDescription } from '../../../../shared/src/snooze';
import { lazy } from './lazy';
import type { LaunchTarget, PFolder, PProject, PSession, PTrack } from '../projects/types';
import { launchNewSession as launchNewSessionChain } from '../../app/shell/open-session';

/** What the Files tab keeps of a project (project-files/files-tab.ts `filesUi`). */
export interface FilesUiLike { root: string | null }
/** What the Files tab keeps of one root of a project (`filesState`): the part the page reads and writes. */
export interface FilesStateLike { selected: string | null; expanded: Set<string>; cache: { clear(): void } }

/** The options a launch takes (resolveDefaultSessionOptions's answer, plus what the item adds). */
export interface LaunchOptions {
  runtime?: string;
  initialPrompt?: string;
  planItem?: { file: string; itemText: string };
  [key: string]: unknown;
}

export const lexical = {
  cachedProjectTree: (): { projects?: PProject[] } | null | undefined => app.cachedProjectTree as { projects?: PProject[] },
  cachedProjectTreeAll: (): { projects?: PProject[] } | null | undefined => app.cachedProjectTreeAll as { projects?: PProject[] },
  /** project-files/files-tab.tsx: how long a Recent Files listing is reused. */
  filesListTtlMs: (): number => FILES_LIST_TTL_MS,
  /** The shell (app/shell/state.ts): the sidebar tab on screen. */
  activeTab: (): string | undefined => app.activeTab,
  /** The shell (app/shell/state.ts): every session by id. */
  sessionMap: (): Map<string, PSession> | undefined => sessionMap() as unknown as Map<string, PSession>,
};

/** common/project-icon.ts's API (a UMD module main uses too: its module.exports is the default export). */
function projectIcon(): { pickProjectIconFile(): Promise<File | null | undefined>; makeProjectIcon(file: File): Promise<string> } {
  const module = ProjectIconModule as unknown as { default?: unknown };
  return (module.default ?? module) as ReturnType<typeof projectIcon>;
}

/** The page's functions this half calls. */
export const more = {
  refreshProjectCounts: lazy<(projectId: string) => void>(() => refreshProjectCounts),
  loadProjects: lazy<() => unknown>(() => loadProjects),
  launchTargetFor: lazy<(project: PProject, track?: PTrack | null) => LaunchTarget>(() => projectHelpers().launchTargetFor),
  resolveDefaultSessionOptions: lazy<(target: LaunchTarget) => Promise<LaunchOptions>>(() => resolveDefaultSessionOptions),
  // The owner's chain, which the project and session windows wrap (wrapLaunchNewSession).
  launchNewSession: lazy<(target: LaunchTarget, options: LaunchOptions) => unknown>(() => launchNewSessionChain as never),
  // The owner's chain, which the project window wraps to relay to the main window (wrapSelectSession).
  selectSession: lazy<(session: PSession) => unknown>(() => selectSession as never),
  cliIcon: lazy<(session: PSession, size?: number) => string>(() => projectHelpers().cliIcon),
  sessionMoveItems: lazy<(session: PSession) => Array<Record<string, unknown>>>(() => sessionMoveItems as unknown as (session: PSession) => Array<Record<string, unknown>>),
  toggleProjectDone: lazy<(project: PProject) => unknown>(() => projectFlows().toggleProjectDone),
  wakeProject: lazy<(project: PProject) => unknown>(() => projectFlows().wakeProject),
  removeProjectFlow: lazy<(project: PProject) => unknown>(() => projectFlows().removeProjectFlow),
  toggleTrackDone: lazy<(project: PProject, track: PTrack, patch: (fields: Record<string, unknown>) => Promise<boolean>) => unknown>(() => projectFlows().toggleTrackDone),
  deleteTrackFlow: lazy<(project: PProject, track: PTrack) => unknown>(() => projectFlows().deleteTrackFlow),
  isProjectSnoozed: lazy<(project: PProject) => boolean>(() => projectFlows().isProjectSnoozed),
  snoozeWakeDescription: lazy<(until: unknown) => string>(() => snoozeWakeDescription as unknown as (until: unknown) => string),
  fileManagerName: lazy<() => string>(() => projectHelpers().fileManagerName),
  treeCopiesOf: lazy<(projectId: string) => Array<Record<string, unknown>>>(() => treeCopiesOf),
  // project-icon.js (src/common): a classic script, not a module of the renderer.
  pickProjectIconFile: lazy<() => Promise<File | null | undefined>>(() => projectIcon().pickProjectIconFile),
  makeProjectIcon: lazy<(file: File) => Promise<string>>(() => projectIcon().makeProjectIcon),
  parsePlan: lazy<(text: string | null) => { phases: unknown[]; done: number; next: { title: string } | null }>(() => parsePlan),
  parseTodos: lazy<(text: string | null) => Array<{ line: number; text: string; done: boolean }>>(() => parseTodos),
  filesUi: lazy<(project: PProject) => FilesUiLike>(() => filesUi),
  filesState: lazy<(project: PProject, root: string) => FilesStateLike>(() => filesState),
};

/**
 * Functions the legacy code called behind a `typeof x === 'function'` guard: the load order of the
 * classic scripts. The islands bundle of index.html (the only page that runs the project page)
 * installs all of them, so they are plain lambdas (see `maybe` of shell-page.ts).
 */
export const maybeMore = {
  knRenderSideCard: (project: PProject, card: HTMLElement | null): Promise<unknown> => knRenderSideCard(project, card),
  renderProjectLanguageServers: (project: PProject, host: HTMLElement | null, detect: HTMLElement | null): unknown => renderProjectLanguageServers(project, host, detect as HTMLButtonElement | null),
  shortProjectPath: (path: string): string => shortProjectPath(path),
};

export type { PFolder, PProject, PSession, PTrack };

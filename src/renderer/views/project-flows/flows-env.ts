// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project flows (promptNewTrack ... removeProjectFlow)
// read from the rest of the page: functions and state they call. The flows are built over a
// FlowsEnv; the page's one is `pageFlowsEnv`, made of the modules that define each name (every
// use is at call time, never at module load: the modules import each other in cycles). The
// golden and unit tests give a stand-in.
import { loadProjects } from '../../app/shell/projects';
import { pollActiveSessions } from '../../app/shell/running';
import { app, el, sessionBusyState, sessionMap } from '../../app/shell/state';
import { forgetPersistedTerminalSession, forgetTerminalHistory, persistTerminalSession } from '../../terminal/terminal-manager';
import { PICONS } from '../../ui/icons';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { gitGraphOpenDialog } from '../git-graph/dialogs/dialogs';
import { leaveProjectViews } from '../project-page/routing';
import { shortPathLabel } from '../project-page/settings';
import { projectHelpers, projectsUi } from '../projects/helpers-island';
import type { ProjectsUi } from '../projects/types';
import { pathBasename } from '../projects/helpers';
import { renderProjectList } from '../projects/list-render';
import { lastAttachedFolder } from '../projects/menus-items';
import { schedulesForProject } from '../schedules/schedules-model';
import { isSessionRunning } from '../sidebar/sessions/model';

export interface FlowFolder {
  path: string;
  mode?: string;
  branch?: string | null;
}

export interface FlowProject {
  id: string;
  name: string;
  slug?: string;
  root?: string;
  status?: string;
  snoozedUntil?: string | null;
  folders?: FlowFolder[];
}

export interface FlowTrack {
  id: string;
  name: string;
  status?: string;
}

export interface FlowSession {
  sessionId: string;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  trackId?: string | null;
  formerTrackName?: string | null;
  archived?: number | boolean;
  type?: string;
  [key: string]: unknown;
}

export interface FlowTask {
  label: string;
  projectPath?: string;
  run?: { running?: boolean } | null;
}

export interface FlowSchedule {
  name?: string;
  trackId?: string | null;
  enabled?: boolean;
}

/** The sessions and tasks still alive in a project (runningWorkInProject). */
export interface RunningWork {
  sessions: FlowSession[];
  tasks: FlowTask[];
  busy?: FlowSession[];
}

export interface PromptOptions {
  title: string;
  label?: string;
  value?: string;
  placeholder?: string;
  confirm?: string;
  help?: string;
  type?: string;
  min?: string;
}

/** The scaffold gitGraphOpenDialog (git-graph-dialogs.js) takes. */
export interface GitGraphDialogOptions {
  title: string;
  bodyHtml: string;
  primaryLabel?: string;
  primaryDanger?: boolean;
  focusSelector?: string;
  onSubmit?: () => unknown;
  onCancel?: () => void;
}

export interface GitGraphDialogHandle {
  dialog: HTMLElement;
  close(): void;
}

export interface FlowsEnv {
  loadProjects(): unknown;
  showPromptDialog(options: PromptOptions): Promise<string | null | undefined>;
  gitGraphOpenDialog(options: GitGraphDialogOptions): GitGraphDialogHandle;
  saveProjectsUi(): void;
  leaveProjectViews(): void;
  renderProjectList(): void;
  pollActiveSessions(): unknown;
  projectSessionsAll(project: FlowProject): FlowSession[];
  isSessionRunning(sessionId: string): boolean;
  /** Absent before projects-view.js runs. */
  readonly taskPseudoProject: ((project: FlowProject) => { tasks?: FlowTask[] } | null | undefined) | undefined;
  sessionTitle(session: FlowSession): string;
  pathBasename(path: string): string;
  shortPathLabel(path: string): string;
  lastAttachedFolder(project: FlowProject): string | null | undefined;
  projectBranchName(project: FlowProject): string | null | undefined;
  forgetTerminalHistory(sessionId: string): void;
  forgetPersistedTerminalSession(sessionId: string): void;
  persistTerminalSession(session: FlowSession): void;
  groupState(sessions: FlowSession[]): string;
  currentProjectTree(): { projects?: FlowProject[] } | null | undefined;
  schedulesForProject(project: FlowProject): FlowSchedule[];
  readonly projectsUi: ProjectsUi;
  readonly placeholder: HTMLElement;
  readonly sessionMap: Map<string, FlowSession>;
  readonly activePtyIds: Set<string>;
  /** Absent before the app shell starts. */
  readonly sessionBusyState: Map<string, boolean> | undefined;
  readonly PICONS: { clock(size: number): string };
}

/** One of the helpers (views/projects/helpers.ts), called when used: they are built when the page installs them. */
const helper = <K extends keyof ReturnType<typeof projectHelpers>>(name: K) => (...args: unknown[]): unknown =>
  (projectHelpers()[name] as (...a: unknown[]) => unknown)(...args);

/** The page's flows environment: each name from the module that defines it. */
export const pageFlowsEnv: FlowsEnv = {
  loadProjects: () => loadProjects(),
  showPromptDialog: (options) => showPromptDialog(options),
  gitGraphOpenDialog: (options) => gitGraphOpenDialog(options as Parameters<typeof gitGraphOpenDialog>[0]) as unknown as GitGraphDialogHandle,
  saveProjectsUi: () => projectHelpers().saveProjectsUi(),
  leaveProjectViews: () => leaveProjectViews(),
  renderProjectList: () => { renderProjectList(); },
  pollActiveSessions: () => pollActiveSessions(),
  projectSessionsAll: helper('projectSessionsAll') as FlowsEnv['projectSessionsAll'],
  isSessionRunning: (sessionId) => isSessionRunning(sessionId),
  get taskPseudoProject() { return projectHelpers().taskPseudoProject as unknown as FlowsEnv['taskPseudoProject']; },
  sessionTitle: helper('sessionTitle') as FlowsEnv['sessionTitle'],
  pathBasename: (path) => pathBasename(path),
  shortPathLabel: (path) => shortPathLabel(path),
  lastAttachedFolder: (project) => lastAttachedFolder(project as never),
  projectBranchName: helper('projectBranchName') as FlowsEnv['projectBranchName'],
  forgetTerminalHistory: (sessionId) => { forgetTerminalHistory(sessionId); },
  forgetPersistedTerminalSession: (sessionId) => { forgetPersistedTerminalSession(sessionId); },
  persistTerminalSession: (session) => { persistTerminalSession(session as never); },
  groupState: helper('groupState') as FlowsEnv['groupState'],
  currentProjectTree: helper('currentProjectTree') as FlowsEnv['currentProjectTree'],
  schedulesForProject: (project) => schedulesForProject(project as never) as unknown as FlowSchedule[],
  get projectsUi() { return projectsUi(); },
  get placeholder() { return el('placeholder'); },
  get sessionMap() { return sessionMap() as unknown as Map<string, FlowSession>; },
  get activePtyIds() { return app.activePtyIds; },
  get sessionBusyState() { return sessionBusyState; },
  get PICONS() { return PICONS as unknown as { clock(size: number): string }; },
};

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's ListEnv (list-env.ts): what the sidebar's project list, drawers, order dragging and
// menus read from the rest of the page, each from the module that defines it (state of the app
// shell through state.ts, the project helpers through projectHelpers(), the flows through
// projectFlows()). Every use is at call time, never at module load: the modules import each other
// in cycles. installProjectList() gives it to list-env.ts. The golden tests give a stand-in.
import { clearUnread, markUnread, sessionEventTime } from '../../app/shell/activity';
import { setActiveSession } from '../../app/shell/core';
import { loadProjects } from '../../app/shell/projects';
import { confirmAndStopSession, dismissSession, isDismissibleSession } from '../../app/shell/running';
import { leaveOutOfSearch, refreshSidebar } from '../../app/shell/sidebar-controls';
import { app, el, responseReadySessions, searchExcluded, sessionMap } from '../../app/shell/state';
import { persistTerminalSession } from '../../terminal/terminal-manager';
import { showContextMenu } from '../../ui/context-menu';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { showNewSessionDialog, showResumeSessionDialog } from '../dialogs/dialogs';
import { showNewSessionPopover } from '../dialogs/new-session-popover';
import { forkSession, launchTerminalSession, resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { openProjectNote } from '../files/note-panel';
import { showNewProjectDialog } from '../new-project/NewProjectDialog';
import { projectFlows } from '../project-flows/island';
import { archivedCounts, fileContent, loadProjectFiles } from '../project-page/project-files';
import { PROJECT_WINDOW_TAB_LABELS, openProjectTabWindow } from '../project-page/project-window';
import { showTrackInDrawer } from '../project-page/reveal';
import { showRememberedProjectView } from '../project-page/routing';
import { chooseProjectIcon } from '../project-page/settings';
import { projectViewerEl } from '../project-page/shell-state';
import { sessionsOfTrack } from '../project-page/TrackCard';
import { showScheduleDialog } from '../schedules/ScheduleDialog';
import { showSquadDialog } from '../schedules/squad-dialog';
import { withReveal } from '../sidebar/reveal';
import { projectSearchResults } from '../sidebar/search-results';
import { toggleSessionStar } from '../sidebar/sessions/actions';
import { isSessionRunning, starIconSvg } from '../sidebar/sessions/model';
import { splitLayouts, splitMenuItems } from '../split/session-split';
import { showJsonlViewer } from '../transcript/viewer';
import { selectSession } from '../stopped-session/stopped-session';
import { noteScreenOfThisWindow } from './env';
import { isPathInside, pathBasename } from './helpers';
import { projectHelpers, projectsUi } from './helpers-island';
import type { ListEnv } from './list-env';
import { sessionRowViews } from './list-env';
import { launchNewSession as launchNewSessionChain, openSession as openSessionChain } from '../../app/shell/open-session';

type Fn = (...args: never[]) => unknown;

// The functions below are typed `never`: assignable to the ListEnv member they stand for (the
// signature is the env's; the module that defines it checks its own).

/** A ListEnv function: `target` is read when it is called (the modules import each other in cycles). */
const call = (target: () => Fn): never =>
  ((...args: unknown[]) => (target() as (...a: unknown[]) => unknown)(...args)) as never;

/** The project helpers' method `name`. */
const helper = (name: string): never => call(() => (projectHelpers() as unknown as Record<string, Fn>)[name]!);

/** The flows' function `name`. */
const flow = (name: string): never => call(() => (projectFlows() as unknown as Record<string, Fn>)[name]!);

export const pageListEnv: ListEnv = {
  // State of the app shell and the page.
  get projectsContent() { return el('projectsContent'); },
  get projectViewer() { return projectViewerEl() as HTMLElement; },
  get terminalHeader() { return el('terminalHeader') ?? undefined; },
  get searchInput() { return el<HTMLInputElement>('searchInput'); },
  get searchMatchIds() { return app.searchMatchIds; },
  get searchExcluded() { return searchExcluded; },
  get cachedProjectTree() { return app.cachedProjectTree as never; },
  get cachedProjectTreeAll() { return app.cachedProjectTreeAll as never; },
  get cachedProjects() { return app.cachedProjects as never; },
  get cachedAllProjects() { return app.cachedAllProjects as never; },
  get showArchived() { return app.showArchived; },
  get visibleSessionCount() { return app.visibleSessionCount; },
  get sessionMaxAgeDays() { return app.sessionMaxAgeDays; },
  get activeSessionId() { return app.activeSessionId; },
  get sessionMap() { return sessionMap() as never; },
  get responseReadySessions() { return responseReadySessions; },
  get projectsUi() { return projectsUi(); },
  get PROJECT_WINDOW_TAB_LABELS() { return PROJECT_WINDOW_TAB_LABELS; },
  // theme/app-theme.ts publishes AppTheme on window and exports no accessor.
  get AppTheme() { return (window as unknown as { AppTheme?: { paint(element: Element): void } }).AppTheme; },
  get SessionRow() { return sessionRowViews().SessionRow; },
  get ArchivedSection() { return sessionRowViews().ArchivedSection; },
  // The project helpers (views/projects/helpers.ts, session-launches.ts).
  projectSessionsAll: helper('projectSessionsAll'),
  sessionState: helper('sessionState'),
  groupState: helper('groupState'),
  runningTasksFor: helper('runningTasksFor'),
  findTreeProject: helper('findTreeProject'),
  markButtonHtml: helper('markButtonHtml'),
  stateDot: helper('stateDot'),
  projectDotState: helper('projectDotState'),
  buildSessionRow: helper('buildSessionRow'),
  buildArchivedSection: helper('buildArchivedSection'),
  archivedSessionsOf: helper('archivedSessionsOf'),
  currentProjectTree: helper('currentProjectTree'),
  saveProjectsUi: helper('saveProjectsUi'),
  projectForSession: helper('projectForSession'),
  selectedProject: helper('selectedProject'),
  updateProjectStatusDots: helper('updateProjectStatusDots'),
  setProjectTab: helper('setProjectTab'),
  rememberProjectOverview: helper('rememberProjectOverview'),
  trackColors: helper('trackColors'),
  launchFromTrack: helper('launchFromTrack'),
  launchTargetFor: helper('launchTargetFor'),
  currentLaunchIndex: helper('currentLaunchIndex'),
  launchGroupOf: helper('launchGroupOf'),
  get launchMenuItems() { return projectHelpers().launchMenuItems as ListEnv['launchMenuItems']; },
  sessionTitle: helper('sessionTitle'),
  toggleArchiveSession: helper('toggleArchiveSession'),
  pathBasename: call(() => pathBasename),
  isPathInside: call(() => isPathInside),
  // The project flows (views/project-flows/flows.ts).
  projectSnoozedKey: flow('projectSnoozedKey'),
  armProjectWakeTimer: flow('armProjectWakeTimer'),
  isProjectSnoozed: flow('isProjectSnoozed'),
  snoozeMenuItems: flow('snoozeMenuItems'),
  stopAllInProject: flow('stopAllInProject'),
  toggleProjectDone: flow('toggleProjectDone'),
  removeProjectFlow: flow('removeProjectFlow'),
  runningWorkInProject: flow('runningWorkInProject'),
  anyRunningWork: flow('anyRunningWork'),
  promptNewTrack: flow('promptNewTrack'),
  renameProjectFlow: flow('renameProjectFlow'),
  renameTrackFlow: flow('renameTrackFlow'),
  toggleTrackDone: flow('toggleTrackDone'),
  deleteTrackFlow: flow('deleteTrackFlow'),
  renameSessionFlow: flow('renameSessionFlow'),
  attachFolderFlow: flow('attachFolderFlow'),
  // The rest of the page, from the modules that define them.
  sessionEventTime: call(() => sessionEventTime),
  fileContent: call(() => fileContent),
  archivedCounts: call(() => archivedCounts),
  starIconSvg: call(() => starIconSvg),
  isSessionRunning: call(() => isSessionRunning),
  projectSearchResults: call(() => projectSearchResults),
  loadProjects: call(() => loadProjects),
  loadProjectFiles: call(() => loadProjectFiles),
  showNewProjectDialog: call(() => showNewProjectDialog),
  leaveOutOfSearch: call(() => leaveOutOfSearch),
  chooseProjectIcon: call(() => chooseProjectIcon),
  showNewSessionPopover: call(() => showNewSessionPopover),
  setActiveSession: call(() => setActiveSession),
  showRememberedProjectView: call(() => showRememberedProjectView),
  // The mouse's back button: main window only (see env.ts).
  get noteScreen() { return noteScreenOfThisWindow(); },
  get splitMenuItems() { return splitMenuItems as ListEnv['splitMenuItems']; },
  splitLayouts: call(() => splitLayouts),
  // The openers (reveal.ts): a by-name call from the detached sidebar brings the main window forward first.
  launchTerminalSession: call(() => withReveal('launchTerminalSession', launchTerminalSession)),
  forkSession: call(() => withReveal('forkSession', forkSession)),
  showJsonlViewer: call(() => withReveal('showJsonlViewer', showJsonlViewer)),
  resolveDefaultSessionOptions: call(() => resolveDefaultSessionOptions),
  // The owners' chains, which the project and session windows wrap (wrapLaunchNewSession, wrapOpenSession).
  launchNewSession: call(() => launchNewSessionChain as never),
  openSession: call(() => openSessionChain as never),
  // The owner's chain: a project window wraps it to relay to the main window (wrapSelectSession).
  selectSession: call(() => selectSession as never),
  showNewSessionDialog: call(() => showNewSessionDialog),
  openProjectTabWindow: call(() => openProjectTabWindow),
  showSquadDialog: call(() => showSquadDialog),
  openProjectNote: call(() => openProjectNote),
  showScheduleDialog: call(() => showScheduleDialog),
  sessionsOfTrack: call(() => sessionsOfTrack),
  showTrackInDrawer: call(() => showTrackInDrawer),
  persistTerminalSession: call(() => persistTerminalSession),
  confirmAndStopSession: call(() => confirmAndStopSession),
  showResumeSessionDialog: call(() => showResumeSessionDialog),
  clearUnread: call(() => clearUnread),
  markUnread: call(() => markUnread),
  refreshSidebar: call(() => refreshSidebar),
  toggleSessionStar: call(() => toggleSessionStar),
  isDismissibleSession: call(() => isDismissibleSession),
  dismissSession: call(() => dismissSession),
  showContextMenu: call(() => showContextMenu),
  showPromptDialog: call(() => showPromptDialog),
};

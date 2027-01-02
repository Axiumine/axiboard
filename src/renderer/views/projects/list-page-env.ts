// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's ListEnv (list-env.ts): what the sidebar's project list, drawers, order dragging and
// menus read from the rest of the page, each from the module that defines it (state of the app
// shell through state.ts, the project helpers through projectHelpers(), the flows through
// projectFlows()). Every use is at call time, never at module load. installProjectList() gives it
// to list-env.ts. The golden tests give a stand-in.
import { maybe } from '../../../common/maybe';
import { clearUnread, markUnread, sessionEventTime } from '../../app/shell/activity';
import { setActiveSession } from '../../app/shell/core';
import { loadProjects } from '../../app/shell/projects';
import { confirmAndStopSession, dismissSession, isDismissibleSession } from '../../app/shell/running';
import { leaveOutOfSearch, refreshSidebar } from '../../app/shell/sidebar-controls';
import { app, el, responseReadySessions, searchExcluded, sessionMap } from '../../app/shell/state';
import { persistTerminalSession } from '../../terminal/terminal-manager';
import { showContextMenu } from '../../ui/context-menu';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { showContinueDialog, showNewSessionDialog, showResumeSessionDialog } from '../dialogs/dialogs';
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
import { shownSearch } from '../../app/shell/sidebar-search';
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

/** A ListEnv function: `target` is read when it is called, not when this module loads. */
const call =
  <A extends unknown[], R>(target: () => (...args: A) => R) =>
  (...args: A): R =>
    target()(...args);

export const pageListEnv: ListEnv = {
  // State of the app shell and the page.
  get projectsContent() {
    return el('projectsContent');
  },
  get projectViewer() {
    return projectViewerEl();
  },
  get terminalHeader() {
    return maybe(el('terminalHeader')) ?? undefined;
  },
  get searchMatchIds() {
    return app.searchMatchIds;
  },
  get searchExcluded() {
    return searchExcluded;
  },
  get cachedProjectTree() {
    return app.cachedProjectTree;
  },
  get cachedProjectTreeAll() {
    return app.cachedProjectTreeAll;
  },
  get cachedProjects() {
    return app.cachedProjects;
  },
  get cachedAllProjects() {
    return app.cachedAllProjects;
  },
  get showArchived() {
    return app.showArchived;
  },
  get visibleSessionCount() {
    return app.visibleSessionCount;
  },
  get sessionMaxAgeDays() {
    return app.sessionMaxAgeDays;
  },
  get activeSessionId() {
    return app.activeSessionId;
  },
  get sessionMap() {
    return sessionMap();
  },
  get responseReadySessions() {
    return responseReadySessions;
  },
  get projectsUi() {
    return projectsUi();
  },
  get PROJECT_WINDOW_TAB_LABELS() {
    return PROJECT_WINDOW_TAB_LABELS;
  },
  // theme/app-theme.ts publishes AppTheme on window and exports no accessor.
  get AppTheme() {
    return window.AppTheme;
  },
  get SessionRow() {
    return sessionRowViews().SessionRow;
  },
  get ArchivedSection() {
    return sessionRowViews().ArchivedSection;
  },
  // The project helpers (views/projects/helpers.ts, session-launches.ts).
  projectSessionsAll: (...args) => projectHelpers().projectSessionsAll(...args),
  sessionState: (...args) => projectHelpers().sessionState(...args),
  groupState: (...args) => projectHelpers().groupState(...args),
  runningTasksFor: (...args) => projectHelpers().runningTasksFor(...args),
  findTreeProject: (...args) => projectHelpers().findTreeProject(...args),
  markButtonHtml: (...args) => projectHelpers().markButtonHtml(...args),
  stateDot: (...args) => projectHelpers().stateDot(...args),
  projectDotState: (...args) => projectHelpers().projectDotState(...args),
  buildSessionRow: (...args) => projectHelpers().buildSessionRow(...args),
  buildArchivedSection: (...args) => projectHelpers().buildArchivedSection(...args),
  archivedSessionsOf: (...args) => projectHelpers().archivedSessionsOf(...args),
  currentProjectTree: (...args) => projectHelpers().currentProjectTree(...args),
  saveProjectsUi: (...args) => projectHelpers().saveProjectsUi(...args),
  projectForSession: (...args) => projectHelpers().projectForSession(...args),
  selectedProject: (...args) => projectHelpers().selectedProject(...args),
  updateProjectStatusDots: (...args) => projectHelpers().updateProjectStatusDots(...args),
  setProjectTab: (...args) => projectHelpers().setProjectTab(...args),
  rememberProjectOverview: (...args) => projectHelpers().rememberProjectOverview(...args),
  trackColors: (...args) => projectHelpers().trackColors(...args),
  launchFromTrack: (...args) => projectHelpers().launchFromTrack(...args),
  launchTargetFor: (...args) => projectHelpers().launchTargetFor(...args),
  currentLaunchIndex: (...args) => projectHelpers().currentLaunchIndex(...args),
  launchGroupOf: (...args) => projectHelpers().launchGroupOf(...args),
  get launchMenuItems() {
    return projectHelpers().launchMenuItems;
  },
  sessionTitle: (...args) => projectHelpers().sessionTitle(...args),
  toggleArchiveSession: (...args) => projectHelpers().toggleArchiveSession(...args),
  pathBasename: call(() => pathBasename),
  isPathInside: call(() => isPathInside),
  // The project flows (views/project-flows/flows.ts).
  projectSnoozedKey: (...args) => projectFlows().projectSnoozedKey(...args),
  armProjectWakeTimer: (...args) => projectFlows().armProjectWakeTimer(...args),
  isProjectSnoozed: (...args) => projectFlows().isProjectSnoozed(...args),
  snoozeMenuItems: (...args) => projectFlows().snoozeMenuItems(...args),
  stopAllInProject: (...args) => projectFlows().stopAllInProject(...args),
  toggleProjectDone: (...args) => projectFlows().toggleProjectDone(...args),
  removeProjectFlow: (...args) => projectFlows().removeProjectFlow(...args),
  runningWorkInProject: (...args) => projectFlows().runningWorkInProject(...args),
  anyRunningWork: (...args) => projectFlows().anyRunningWork(...args),
  promptNewTrack: (...args) => projectFlows().promptNewTrack(...args),
  renameProjectFlow: (...args) => projectFlows().renameProjectFlow(...args),
  renameTrackFlow: (...args) => projectFlows().renameTrackFlow(...args),
  toggleTrackDone: (...args) => projectFlows().toggleTrackDone(...args),
  deleteTrackFlow: (...args) => projectFlows().deleteTrackFlow(...args),
  renameSessionFlow: (...args) => projectFlows().renameSessionFlow(...args),
  attachFolderFlow: (...args) => projectFlows().attachFolderFlow(...args),
  // The rest of the page, from the modules that define them.
  sessionEventTime: call(() => sessionEventTime),
  fileContent: call(() => fileContent),
  archivedCounts: call(() => archivedCounts),
  starIconSvg: call(() => starIconSvg),
  isSessionRunning: call(() => isSessionRunning),
  projectSearchResults: call(() => projectSearchResults),
  shownSearch: call(() => shownSearch),
  loadProjects: call(() => loadProjects),
  loadProjectFiles: call(() => loadProjectFiles),
  showNewProjectDialog: call(() => showNewProjectDialog),
  leaveOutOfSearch: call(() => leaveOutOfSearch),
  chooseProjectIcon: call(() => chooseProjectIcon),
  showNewSessionPopover: call(() => showNewSessionPopover),
  setActiveSession: call(() => setActiveSession),
  showRememberedProjectView: call(() => showRememberedProjectView),
  // The mouse's back button: main window only (see env.ts).
  get noteScreen() {
    return noteScreenOfThisWindow();
  },
  get splitMenuItems() {
    return splitMenuItems;
  },
  splitLayouts: call(() => splitLayouts),
  // The openers (reveal.ts): a by-name call from the detached sidebar brings the main window forward first.
  launchTerminalSession: call(() => withReveal('launchTerminalSession', launchTerminalSession)),
  forkSession: call(() => withReveal('forkSession', forkSession)),
  showJsonlViewer: call(() => withReveal('showJsonlViewer', showJsonlViewer)),
  showContinueDialog: call(() => withReveal('showContinueDialog', showContinueDialog)),
  resolveDefaultSessionOptions: call(() => resolveDefaultSessionOptions),
  // The owners' chains, which the project and session windows wrap (wrapLaunchNewSession, wrapOpenSession).
  launchNewSession: call(() => launchNewSessionChain),
  openSession: call(() => openSessionChain),
  // The owner's chain: a project window wraps it to relay to the main window (wrapSelectSession).
  selectSession: call(() => selectSession),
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

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell's services call of the views, and of each other, that import them: given by app/wire/shell.ts.
import { seam } from '../../state/seam';
import type * as SessionLaunch from '../../views/dialogs/session-launch';
import type * as Grid from '../../views/grid/grid-view';
import type * as OverviewPanel from '../../views/overview/panel';
import type * as Plans from '../../views/plans/controller';
import type * as Routing from '../../views/project-page/routing';
import type * as Schedules from '../../views/schedules/schedules-model';
import type * as Settings from '../../views/settings/SettingsPanel';
import type * as SessionsModel from '../../views/sidebar/sessions/model';
import type * as SessionsRender from '../../views/sidebar/sessions/render';
import type * as StoppedSessions from '../../views/stopped-session/stopped-session';
import type * as TaskManager from '../../views/task-manager/island';
import type * as TaskRunner from '../../views/task-runner/task-runner';
import type * as SidebarControls from './sidebar-controls';
import type * as StatusBar from './status-bar';

/** activity.ts: the project page follows the session events. */
export const [activityPage, setActivityPage] = seam<{ routing: typeof Routing }>('the project page of the session events');

/** open-session.ts */
export const [launchDialogs, setLaunchDialogs] = seam<{ sessionLaunch: typeof SessionLaunch }>('the launch dialogs of the sessions');

/** projects.ts: what reloading the lists calls. */
export interface ListsPage {
  sessionLaunch: typeof SessionLaunch;
  schedules: typeof Schedules;
  taskRunner: typeof TaskRunner;
  sidebar: typeof SidebarControls;
  statusBar: typeof StatusBar;
}
export const [listsPage, setListsPage] = seam<ListsPage>('the page of the project lists');

/** running.ts */
export interface RunningPage {
  grid: typeof Grid;
  stoppedSessions: typeof StoppedSessions;
  taskRunner: typeof TaskRunner;
  sidebar: typeof SidebarControls;
}
export const [runningPage, setRunningPage] = seam<RunningPage>('the page of the running sessions');

/** sidebar-controls.ts: what the sidebar's controls draw and open. */
export interface SidebarPage {
  overviewPanel: typeof OverviewPanel;
  plans: typeof Plans;
  routing: typeof Routing;
  settings: typeof Settings;
  sessionsModel: typeof SessionsModel;
  sessionsRender: typeof SessionsRender;
  taskManager: typeof TaskManager;
}
export const [sidebarPage, setSidebarPage] = seam<SidebarPage>('the page of the sidebar');

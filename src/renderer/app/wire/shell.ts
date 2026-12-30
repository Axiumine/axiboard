// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell's services are given of the views (and services) that import them.
import * as sessionLaunch from '../../views/dialogs/session-launch';
import * as grid from '../../views/grid/grid-view';
import * as overviewPanel from '../../views/overview/panel';
import * as plans from '../../views/plans/controller';
import * as routing from '../../views/project-page/routing';
import * as schedules from '../../views/schedules/schedules-model';
import * as settings from '../../views/settings/SettingsPanel';
import * as sessionsModel from '../../views/sidebar/sessions/model';
import * as sessionsRender from '../../views/sidebar/sessions/render';
import * as stoppedSessions from '../../views/stopped-session/stopped-session';
import * as taskManager from '../../views/task-manager/island';
import * as taskRunner from '../../views/task-runner/task-runner';
import { setActivityPage, setLaunchDialogs, setListsPage, setRunningPage, setSidebarPage } from '../shell/seams';
import * as sidebar from '../shell/sidebar-controls';
import * as statusBar from '../shell/status-bar';

export function wireShell(): void {
  setActivityPage({ routing });
  setLaunchDialogs({ sessionLaunch });
  setListsPage({ sessionLaunch, schedules, taskRunner, sidebar, statusBar });
  setRunningPage({ grid, stoppedSessions, taskRunner, sidebar });
  setSidebarPage({ overviewPanel, plans, routing, settings, sessionsModel, sessionsRender, taskManager });
}

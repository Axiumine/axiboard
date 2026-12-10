// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Task Manager reads from the page it is in: the helpers of ui/utils.ts
// and ui/icons.ts, and in the main window the app's state (app/shell/state.ts)
// and the functions it calls there. usage-chart is the shared module itself.
import * as UsageChart from '../../../../shared/src/usage-chart';
import { noteScreen } from '../../app/nav/nav-back';
import { showSession } from '../../terminal/terminal-manager';
import { setActiveSession } from '../../app/shell/core';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { app, openSessions, pendingSessions, sessionMap } from '../../app/shell/state';
import { ICONS } from '../../ui/icons';
import { LAUNCH_CLIS, cleanDisplayName, cliIconClass, harnessIcon, harnessLabel, shortProjectPath } from '../../ui/utils';
import { reopenCoveredOverview } from '../overview/overview';
import { hideProjectChrome } from '../project-page/routing';
import { selectSession } from '../stopped-session/stopped-session';
import { showTaskLog } from '../task-runner/task-runner';
import type { SessionInfo } from './types';

export interface LegacyGlobals {
  UsageChart: typeof UsageChart;
  ICONS: { terminal(size: number): string };
  LAUNCH_CLIS: readonly string[];
  harnessLabel(id: string): string;
  harnessIcon(id: string, size: number, cls: string): string;
  cliIconClass(id: string): string;
  cleanDisplayName(name: string | undefined): string;
  shortProjectPath(path: string): string;
}

export const legacy = (): LegacyGlobals => ({
  UsageChart,
  ICONS,
  LAUNCH_CLIS,
  harnessLabel,
  harnessIcon,
  cliIconClass,
  cleanDisplayName: (name) => cleanDisplayName(name) ?? '',
  shortProjectPath,
});

/** What the Task Manager calls in the main window. */
export interface MainWindowCalls {
  setActiveSession(id: string | null): void;
  refreshSidebar(): void;
  selectSession(session: SessionInfo): void;
  showSession(id: string): void;
  showTaskLog(projectPath: string | undefined, label: string | undefined): void;
  hideProjectChrome(): void;
  noteScreen(): void;
  reopenCoveredOverview(): boolean;
}

/**
 * The main window's functions the Task Manager calls, a seam the tests point
 * at recorders. showSession goes through the chain of its wrappers
 * (terminal-manager.ts); selectSession through its chain (stopped-session.ts),
 * which a project window wraps to relay to the main window.
 */
export const mainWindowCalls: MainWindowCalls = {
  setActiveSession: (id) => setActiveSession(id),
  refreshSidebar: () => refreshSidebar(),
  selectSession: (session) => { void selectSession(session as never); },
  showSession: (id) => { showSession(id); },
  showTaskLog: (projectPath, label) => { void showTaskLog(projectPath as string, label as string); },
  hideProjectChrome: () => hideProjectChrome(),
  noteScreen: () => noteScreen(),
  reopenCoveredOverview: () => reopenCoveredOverview(),
};

/** The main window's state and calls the Task Manager uses. */
export interface MainWindowGlobals extends MainWindowCalls {
  sessionMap: Map<string, SessionInfo>;
  pendingSessions: Map<string, { session?: SessionInfo }>;
  openSessions: Map<string, unknown>;
  activePtyIds: Set<string>;
  activeSessionId: string | null;
  gridViewActive: boolean;
}

/** The app's state (read when called: it changes as the user works) and the main window's calls. */
export const appGlobals = (): MainWindowGlobals => ({
  ...mainWindowCalls,
  sessionMap: sessionMap() as unknown as MainWindowGlobals['sessionMap'],
  pendingSessions: pendingSessions as unknown as MainWindowGlobals['pendingSessions'],
  openSessions,
  activePtyIds: app.activePtyIds,
  activeSessionId: app.activeSessionId ?? null,
  gridViewActive: !!app.gridViewActive,
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's tab in a window of its own: which tabs may have one, what such a
// window is, what it may ask the main window to do, and which events reach it.
// Moved from main.js unchanged. createProjectWindows is made where main.js had
// the windows, and adds its sink there; main.js's state is read through `get`
// when a window opens.
import type { BrowserWindow } from 'electron';
import { logLoad } from './page-load';
import type { PageWindowSpec, WindowSettings } from './page-windows';
import { isMapWindow } from '../../common/session-map-window';

export interface ProjectWindowsDeps {
  bringForward: (win: BrowserWindow) => void;
  createPageWindow: (kind: string, spec: PageWindowSpec, options: { offset: number; inactive: boolean } & Partial<{ bounds: WindowSettings | null | undefined }>) => BrowserWindow;
  appPaths: { page(name: string): string };
  rememberOpenWindows: () => void;
}

// --- A project's tab in a window of its own ---
// From the button beside each tab of a project's page: index.html again, as
// a window without the sidebar and the terminals (src/renderer/views/project-page/project-window.ts).
// A session it opens goes to the main window, which has the terminals. One
// window per project and tab; each tab remembers its window's place and size,
// and whether it stays on top. They close with the main window. A tab's
// window can move to another tab (switch-project-window-tab). 'note' is the
// project's note.md (src/renderer/views/files/note-panel.tsx), in a smaller window.
export const PROJECT_WINDOW_TABS = new Set(['overview', 'sessions', 'workboard', 'plan', 'todos', 'files', 'git', 'hg', 'factory', 'activity', 'knowledge', 'env', 'queue', 'settings', 'note']);
// webview: the Git tab's Pull Requests can open a pull request's page in a panel.
export const PROJECT_WINDOW_SPEC = { title: 'Axiboard', width: 1000, height: 760, minWidth: 520, minHeight: 360, onTop: false, webview: true };
export const MAP_WINDOW_SPEC = { title: 'Session map', width: 1320, height: 860, minWidth: 640, minHeight: 420, onTop: false, webview: true };
export const NOTE_WINDOW_SPEC = { title: 'Note', width: 560, height: 640, minWidth: 340, minHeight: 260, onTop: false };
// What a project window asks the main window to do (the renderer's onProjectWindowRun handler, app/shell/init.ts).
const SPECS = new Map<string, PageWindowSpec>([
  ['note', NOTE_WINDOW_SPEC],
  ['map', MAP_WINDOW_SPEC],
]);
export const PROJECT_WINDOW_RUN = new Set(['openSession', 'selectSession', 'showSession', 'launchNewSession', 'openRawTerminalSession', 'openAgentPage', 'openTrialDraft', 'openConversation', 'openStartedSession', 'restartSession', 'runSessionsAction', 'goToMapTarget']);
// The events a project's page lives on. Terminal output, notices and the
// rest stay with the main window. Its session rows show the context, and
// keep it through a session's change of id.
export const PROJECT_WINDOW_EVENTS = new Set([
  'projects-changed',
  'project-plan-changed',
  'git-graph-repo-changed',
  'git-graph-action-progress',
  'task-state-changed',
  'project-tasks-changed',
  'harnesses-changed',
  'file-changed',
  'knowledge-changed',
  'factory-changed',
  'activity-changed',
  'database-changed',
  'merge-queue-changed',
  'merge-queue-dashboard-data',
  'merge-queue-dashboard-exit',
  'cli-busy-state',
  'cli-subagent-state',
  'terminal-notification',
  'process-exited',
  'session-context',
  'session-quiet',
  'session-awaiting',
  'session-detected',
  'session-forked',
  'handoffs-changed',
  'session-changes-changed',
  'session-pull-requests-changed',
  'sessions-later-changed',
  'confirmations-changed',
  'overview-layout-changed',
  'workboard-changed',
  'workboard-tables-changed',
  'overview-source-changed',
  'chosen-remote-changed',
  'agent-profiles-changed',
]);

const isProjectId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200;

export function createProjectWindows(addSink: (sink: (channel: string, args: unknown[]) => void) => unknown, get: () => ProjectWindowsDeps) {
  const projectWindows = new Map<string, BrowserWindow>(); // `${projectId}\n${tab}` → BrowserWindow

  addSink((channel: string, args: unknown[]) => {
    if (!PROJECT_WINDOW_EVENTS.has(channel)) return;
    for (const win of projectWindows.values()) if (!win.isDestroyed()) win.webContents.send(channel, ...args);
  });

  function openProjectWindow(projectId: unknown, tab: string, { bounds, inactive = false }: { bounds?: WindowSettings | null | undefined; inactive?: boolean } = {}): boolean {
    const { bringForward, createPageWindow, appPaths, rememberOpenWindows } = get();
    if (!isProjectId(projectId) || !(PROJECT_WINDOW_TABS.has(tab) || isMapWindow(projectId, tab))) return false;
    const key = `${projectId}\n${tab}`;
    const open = projectWindows.get(key);
    if (open && !open.isDestroyed()) {
      bringForward(open);
      return true;
    }
    const kind = `project-${tab}`;
    const sameKind = [...projectWindows.keys()].filter((k) => k.endsWith(`\n${tab}`)).length;
    const spec = SPECS.get(tab) ?? PROJECT_WINDOW_SPEC;
    const win = createPageWindow(kind, spec, { offset: 24 * sameKind, bounds, inactive });
    projectWindows.set(key, win);
    logLoad(win.loadFile(appPaths.page('index.html'), { query: { projectWindow: projectId, tab } }), `the ${tab} window of a project`);
    win.on('closed', () => {
      // Under the tab it shows now, which may not be the one it opened on.
      for (const [k, w] of projectWindows) if (w === win) projectWindows.delete(k);
      rememberOpenWindows();
    });
    rememberOpenWindows();
    return true;
  }

  return { projectWindows, openProjectWindow };
}

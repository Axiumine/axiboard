// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tab of a project in a window of its own (main.js openProjectWindow): index.html?projectWindow=<project id>&tab=<tab>.
// The same page as the main window, without the sidebar and the terminals (style.css
// body.project-window). It shows one project on one tab (showProjectWindow). A session it opens, or
// starts, goes to the main window, which has the terminals. Formerly project-window.js and the
// "A tab of the project in a window of its own" section of projects-view.js.
//
// installProjectWindow() does what project-window.js did as it loaded (the page's PROJECT_WINDOW,
// the body class, the once-listener that sends the main window's session functions there).
import { call, maybe } from './shell-page';
import { own } from './shell-calls';
import { wrapLaunchNewSession, wrapOpenSession } from '../../app/shell/open-session';
import { app, el } from '../../app/shell/state';
import { projectWindow as stateProjectWindow, setProjectWindowInfo } from '../../app/shell/window-mode';
import { wrapShowSession } from '../../terminal/terminal-manager';
import { wrapSelectSession } from '../stopped-session/stopped-session';
import { startFailedElsewhere, wrapOpenRawTerminalSession } from '../dialogs/session-launch';
import { isOverviewUnsaved, leaveOverview } from '../overview/edit/leave';
import { projectsUi } from '../projects/helpers-island';
import { windowSession } from './window-session';
import { optionalApi } from '../../state/optional-api';
import type { ShellProject } from './shell-state';
import { present } from '../../../common/present';
import { isMapWindow } from '../../../common/session-map-window';
import { fieldsOf, isRecord } from '../../../common/unknown-values';

/** With `compare` ({ repo, hashes, labels, subjects }), the window shows only the comparison of those commits (main.js openGitCompareWindow). */
export interface ProjectWindowCompare {
  repo: string;
  hashes: string[];
  labels?: string[];
  subjects?: string[];
}

/** With `file` ({ repo, path, kind, fromRev, toRev, … }), only that file of the Git History (main.js openGitFileWindow). */
export type ProjectWindowFile = Parameters<typeof call.gitGraphRenderFileWindow>[2] & { [key: string]: unknown };

/** With `changes` ({ repo }), only the Uncommitted Changes of that repository (main.js openGitChangesWindow). */
export interface ProjectWindowChanges {
  repo: string;
}

// A type, not an interface: app/shell/window-mode.ts keeps it as a record.
export type ProjectWindowInfo = {
  projectId: string;
  tab: string;
  compare: ProjectWindowCompare | null;
  file: ProjectWindowFile | null;
  changes?: ProjectWindowChanges | null;
};

/** Every tab but Session, whose terminal stays in the main window. */
export const PROJECT_WINDOW_TAB_LABELS: Record<string, string> = {
  overview: 'Overview',
  sessions: 'Sessions',
  workboard: 'Workboard',
  plan: 'Plan',
  todos: 'Todos',
  files: 'Files',
  git: 'Git',
  hg: 'Mercurial',
  factory: 'Factory',
  activity: 'Activity',
  knowledge: 'Node Knowledge',
  env: 'Preload',
  queue: 'Queue',
  settings: 'Settings',
};
export const PROJECT_WINDOW_TAB_ORDER: readonly string[] = ['overview', 'sessions', 'workboard', 'plan', 'todos', 'files', 'git', 'hg', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings'];

/** What the main window does for this one (main.js PROJECT_WINDOW_RUN). */
export const PROJECT_WINDOW_RUN: readonly string[] = ['openSession', 'selectSession', 'showSession', 'launchNewSession', 'openRawTerminalSession', 'openAgentPage', 'openTrialDraft', 'openConversation', 'openStartedSession', 'restartSession', 'runSessionsAction', 'goToMapTarget'];

/** `name` run in the main window with what it is given: it stands for the function of that name, whose answer is the main window's. */
function relay(name: string): (...args: unknown[]) => never;
function relay(name: string): (...args: unknown[]) => unknown {
  return (...args) => window.api.runInMainWindow(name, args);
}

/** A query value that holds JSON: parsed, or null when it is not. */
function queryJson(query: URLSearchParams, name: string): unknown {
  try {
    return JSON.parse(query.get(name) || 'null');
  } catch {
    return null;
  }
}

// The query's values come from main, which writes them: what is asked of them is what the window cannot do without.
const isCompare = (value: unknown): value is ProjectWindowCompare => isRecord(value) && typeof value.repo === 'string' && Array.isArray(value.hashes);
const isFile = (value: unknown): value is ProjectWindowFile => isRecord(value) && typeof value.repo === 'string' && typeof value.path === 'string' && !!value.path;

/** The window's project and tab from the page's query string; null in the main window. */
export function parseProjectWindow(search: string): ProjectWindowInfo | null {
  try {
    const query = new URLSearchParams(search);
    const projectId = query.get('projectWindow');
    if (!projectId) return null;
    const parsedCompare = queryJson(query, 'compare');
    const compare = isCompare(parsedCompare) ? parsedCompare : null;
    const parsedFile = queryJson(query, 'file');
    const file = isFile(parsedFile) ? parsedFile : null;
    const { repo } = fieldsOf(queryJson(query, 'changes'));
    const changes: ProjectWindowChanges | null = typeof repo === 'string' && repo ? { repo } : null;
    return { projectId, tab: query.get('tab') || 'overview', compare, file, ...(changes ? { changes } : {}) };
  } catch {
    return null;
  }
}

/** The page's project window state as it is now (null in the main window): what project-window.js left as PROJECT_WINDOW, made by installProjectWindow; read when used. */
export function projectWindow(): ProjectWindowInfo | null;
export function projectWindow(): Record<string, unknown> | null {
  return stateProjectWindow(); // what installProjectWindow gave it
}

/** The window of the session map, which shows one project or another beside it: its address says so, whatever project it is on. */
export function isMapOwnWindow(): boolean {
  const query = new URLSearchParams(location.search);
  return isMapWindow(query.get('projectWindow'), query.get('tab'));
}

/** project-window.js as it loaded: the window's own state, and the main window's functions sent there once every script has run. */
export function installProjectWindow(): ProjectWindowInfo | null {
  const info = parseProjectWindow(location.search);
  setProjectWindowInfo(info);
  if (info) {
    document.body.classList.add('project-window');
    // A raw terminal the main window could not start for this window: its row stops running, and the reason is shown here (unless the main window shows it).
    window.api.onRelayedStartFailed((startId, error) => startFailedElsewhere(startId, error));
    // Every script has run by now: their functions are replaced where they are
    // looked up, so every caller reaches the main window.
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        // The owners' chains (R23c, R23e): from now on every caller of these reaches the main window.
        wrapOpenSession(() => relay('openSession'));
        wrapSelectSession(() => relay('selectSession'));
        wrapShowSession(() => relay('showSession'));
        wrapLaunchNewSession(() => relay('launchNewSession'));
        wrapOpenRawTerminalSession(() => relay('openRawTerminalSession'));
      },
      { once: true },
    );
  }
  return info;
}

/**
 * A tab chosen in a tab's window: the window moves to it (main.js keeps it
 * under its new tab, to open it there again at the next start). When that
 * tab already has a window of its own, main.js brings that one forward and
 * this window stays as it is.
 */
export async function switchProjectWindowTab(project: ShellProject, tab: string): Promise<void> {
  const win = projectWindow();
  if (!win || win.tab === tab || !PROJECT_WINDOW_TAB_LABELS[tab]) return;
  if (isOverviewUnsaved() && !(await leaveOverview())) return;
  // Every window of a project is under its tab in main; the map's stays the map's.
  if (isMapOwnWindow()) {
    drawTab(win, project, tab);
    return;
  }
  let result: unknown;
  try {
    result = await window.api.switchProjectWindowTab(tab);
  } catch {
    return;
  }
  if (!fieldsOf(result).switched) return;
  // A reload of the window shows the tab it is on now.
  try {
    const url = new URL(location.href);
    url.searchParams.set('tab', tab);
    history.replaceState(null, '', url.href);
  } catch {
    /* the address is a nicety */
  }
  drawTab(win, project, tab);
}

function drawTab(win: ProjectWindowInfo, project: ShellProject, tab: string): void {
  win.projectId = project.id;
  win.tab = tab;
  projectsUi().selectedProjectId = project.id;
  call.setProjectTab(project, tab);
  // The map's own window has no page until something is opened beside the map.
  if (isMapOwnWindow()) own.showProjectOverview();
  else own.renderOverview();
}

/** In the window of a project, its tab, and in Sessions one of its sessions. The map's own window moves to any project. */
export async function showProjectHere(project: ShellProject, tab: string, sessionId?: string): Promise<void> {
  const win = projectWindow();
  if (!win) return;
  if (sessionId) windowSession.set(sessionId);
  if (isOverviewUnsaved() && !(await leaveOverview())) return;
  if (win.projectId !== project.id || win.tab !== tab) drawTab(win, project, tab);
}

/** A tab of the project in a window of its own; the Files one shows what this page shows (project-files-view.js). */
export function openProjectTabWindow(project: ShellProject, tab: string): Promise<unknown> {
  if (tab === 'files') maybe.leaveFilesViewForWindow?.(project);
  return window.api.openProjectWindow(project.id, tab);
}

/** A Compare window's page (main.js openGitCompareWindow): the comparison of its commits, filling the window. */
export function renderGitCompareWindow(project: ShellProject, body: HTMLElement): void {
  const { repo, hashes, labels, subjects } = present(present(projectWindow(), 'project window').compare, 'comparison');
  call.gitGraphRenderCompareView(body, { projectId: project.id, repoPath: repo, hashes, labels: labels || [], subjects: subjects || [] });
}

/** A Changes window's page (main.js openGitChangesWindow): the Uncommitted Changes of one repository, filling the window. */
export function renderGitChangesWindow(project: ShellProject, body: HTMLElement): void {
  const { repo } = present(present(projectWindow(), 'project window').changes, 'repository of the changes');
  const host = document.createElement('div');
  body.replaceChildren(host);
  call.renderProjectGitTab(project, host, { repoPath: repo });
  host.classList.add('git-changes-window');
}

/** A file window's page (main.js openGitFileWindow): one file of the Git History, filling the window. */
export function renderGitFileWindow(project: ShellProject, body: HTMLElement): void {
  void call.gitGraphRenderFileWindow(body, project.id, present(present(projectWindow(), 'project window').file, 'file'));
}

/** What the Overview in another window asked for while this one was loading comes now (views/overview/grid-island.ts). */
const tellReady = (): void => {
  optionalApi()?.tabWindowReady?.();
};

/** A project window's page, once the projects are loaded: its project on its tab. */
export function showProjectWindow(): void {
  app.activeTab = 'projects';
  const placeholder = el('placeholder');
  const note = placeholder.querySelector('p');
  if (note) note.textContent = 'This project is not in Axiboard any more.';
  const win = present(projectWindow(), 'project window');
  if (isMapOwnWindow()) {
    document.title = 'Session map';
    tellReady();
    return;
  }
  const project = call.findTreeProject(win.projectId);
  if (!project) {
    document.title = 'Project not found';
    placeholder.style.display = '';
    tellReady();
    return;
  }
  projectsUi().selectedProjectId = project.id;
  call.setProjectTab(project, PROJECT_WINDOW_TAB_LABELS[win.tab] ? win.tab : 'overview');
  call.drawWithFilesViewFromMain(project, () => own.showProjectOverview());
  tellReady();
}

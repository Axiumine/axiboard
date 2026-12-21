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
import { projectsUi } from '../projects/helpers-island';
import type { ShellProject } from './shell-state';

/** With `compare` ({ repo, hashes, labels, subjects }), the window shows only the comparison of those commits (main.js openGitCompareWindow). */
export interface ProjectWindowCompare {
  repo: string;
  hashes: unknown[];
  labels?: unknown[];
  subjects?: unknown[];
}

/** With `file` ({ repo, path, kind, fromRev, toRev, … }), only that file of the Git History (main.js openGitFileWindow). */
export interface ProjectWindowFile {
  repo: string;
  path: string;
  [key: string]: unknown;
}

/** With `changes` ({ repo }), only the Uncommitted Changes of that repository (main.js openGitChangesWindow). */
export interface ProjectWindowChanges {
  repo: string;
}

export interface ProjectWindowInfo {
  projectId: string;
  tab: string;
  compare: ProjectWindowCompare | null;
  file: ProjectWindowFile | null;
  changes?: ProjectWindowChanges | null;
}

/** Every tab but Session, whose terminal stays in the main window. */
export const PROJECT_WINDOW_TAB_LABELS: Record<string, string> = { overview: 'Overview', plan: 'Plan', todos: 'Todos', files: 'Files', git: 'Git', factory: 'Factory', activity: 'Activity', knowledge: 'Node Knowledge', env: 'Preload', settings: 'Settings' };
export const PROJECT_WINDOW_TAB_ORDER: readonly string[] = ['overview', 'plan', 'todos', 'files', 'git', 'factory', 'activity', 'knowledge', 'env', 'settings'];

/** What the main window does for this one (main.js PROJECT_WINDOW_RUN). */
export const PROJECT_WINDOW_RUN: readonly string[] = ['openSession', 'selectSession', 'showSession', 'launchNewSession', 'openRawTerminalSession', 'openConversation', 'openStartedSession'];

/** A query value that holds JSON: parsed, or null when it is not. */
function queryJson(query: URLSearchParams, name: string): unknown {
  try { return JSON.parse(query.get(name) || 'null'); } catch { return null; }
}

/** The window's project and tab from the page's query string; null in the main window. */
export function parseProjectWindow(search: string): ProjectWindowInfo | null {
  try {
    const query = new URLSearchParams(search);
    const projectId = query.get('projectWindow');
    if (!projectId) return null;
    let compare: ProjectWindowCompare | null = null;
    const parsedCompare = queryJson(query, 'compare') as Partial<ProjectWindowCompare> | null;
    if (parsedCompare && typeof parsedCompare.repo === 'string' && Array.isArray(parsedCompare.hashes)) compare = parsedCompare as ProjectWindowCompare;
    let file: ProjectWindowFile | null = null;
    const parsedFile = queryJson(query, 'file') as Partial<ProjectWindowFile> | null;
    if (parsedFile && typeof parsedFile.repo === 'string' && typeof parsedFile.path === 'string' && parsedFile.path) file = parsedFile as ProjectWindowFile;
    const parsedChanges = queryJson(query, 'changes') as Partial<ProjectWindowChanges> | null;
    const changes = parsedChanges && typeof parsedChanges.repo === 'string' && parsedChanges.repo ? { repo: parsedChanges.repo } : null;
    return { projectId, tab: query.get('tab') || 'overview', compare, file, ...(changes ? { changes } : {}) };
  } catch { return null; }
}

/** The page's project window state as it is now (null in the main window): what project-window.js left as PROJECT_WINDOW, made by installProjectWindow; read when used. */
export function projectWindow(): ProjectWindowInfo | null {
  return stateProjectWindow() as unknown as ProjectWindowInfo | null;
}

/** project-window.js as it loaded: the window's own state, and the main window's functions sent there once every script has run. */
export function installProjectWindow(): ProjectWindowInfo | null {
  const info = parseProjectWindow(location.search);
  setProjectWindowInfo(info as unknown as Record<string, unknown> | null);
  if (info) {
    document.body.classList.add('project-window');
    // A raw terminal the main window could not start for this window: its row stops running, and the reason is shown here (unless the main window shows it).
    window.api.onRelayedStartFailed((startId, error) => startFailedElsewhere(startId as string | null, error as string));
    // Every script has run by now: their functions are replaced where they are
    // looked up, so every caller reaches the main window.
    document.addEventListener('DOMContentLoaded', () => {
      const relay = (name: string) => (...args: unknown[]): never => window.api.runInMainWindow(name, args) as never;
      // The owners' chains (R23c, R23e): from now on every caller of these reaches the main window.
      wrapOpenSession(() => relay('openSession'));
      wrapSelectSession(() => relay('selectSession'));
      wrapShowSession(() => relay('showSession'));
      wrapLaunchNewSession(() => relay('launchNewSession'));
      wrapOpenRawTerminalSession(() => relay('openRawTerminalSession'));
    }, { once: true });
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
  let result: unknown;
  try { result = await window.api.switchProjectWindowTab(tab); } catch { return; }
  if (!(result as { switched?: unknown } | null)?.switched) return;
  win.tab = tab;
  // A reload of the window shows the tab it is on now.
  try {
    const url = new URL(location.href);
    url.searchParams.set('tab', tab);
    history.replaceState(null, '', url.href);
  } catch { /* the address is a nicety */ }
  call.setProjectTab(project, tab);
  own.renderOverview();
}

/** A tab of the project in a window of its own; the Files one shows what this page shows (project-files-view.js). */
export function openProjectTabWindow(project: ShellProject, tab: string): Promise<unknown> {
  if (tab === 'files') maybe.leaveFilesViewForWindow?.(project);
  return window.api.openProjectWindow(project.id, tab);
}

/** A Compare window's page (main.js openGitCompareWindow): the comparison of its commits, filling the window. */
export function renderGitCompareWindow(project: ShellProject, body: HTMLElement): void {
  const { repo, hashes, labels, subjects } = projectWindow()!.compare!;
  call.gitGraphRenderCompareView(body, { projectId: project.id, repoPath: repo, hashes, labels: labels || [], subjects: subjects || [] });
}

/** A Changes window's page (main.js openGitChangesWindow): the Uncommitted Changes of one repository, filling the window. */
export function renderGitChangesWindow(project: ShellProject, body: HTMLElement): void {
  const { repo } = projectWindow()!.changes!;
  const host = document.createElement('div');
  body.replaceChildren(host);
  call.renderProjectGitTab(project, host, { repoPath: repo });
  host.classList.add('git-changes-window');
}

/** A file window's page (main.js openGitFileWindow): one file of the Git History, filling the window. */
export function renderGitFileWindow(project: ShellProject, body: HTMLElement): void {
  call.gitGraphRenderFileWindow(body, project.id, projectWindow()!.file);
}

/** A project window's page, once the projects are loaded: its project on its tab. */
export function showProjectWindow(): void {
  app.activeTab = 'projects';
  const placeholder = el('placeholder');
  const note = placeholder.querySelector('p');
  if (note) note.textContent = 'This project is not in Axiboard any more.';
  const win = projectWindow()!;
  const project = call.findTreeProject(win.projectId);
  if (!project) {
    document.title = 'Project not found';
    placeholder.style.display = '';
    return;
  }
  projectsUi().selectedProjectId = project.id;
  call.setProjectTab(project, PROJECT_WINDOW_TAB_LABELS[win.tab] ? win.tab : 'overview');
  call.drawWithFilesViewFromMain(project, () => own.showProjectOverview());
}

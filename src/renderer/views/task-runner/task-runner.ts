// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Compact .vscode/tasks.json launcher and retained task log terminals.
// Project data is hydrated before sidebar rendering; task processes themselves
// live in the main process so renderer reloads can reattach to their output.
//
// What the classic script task-runner.js was (R17): the task buttons with their
// running count, the task popover (its body is TaskPopover.tsx), the task log
// view with its own xterm per task, run / restart / stop, and the listeners
// that keep them current. Its names (showTaskPopover, createProjectTaskButton,
// tasksByPath, activeTaskView, restoreActiveTaskView...) are page globals only in
// the tests' worlds (testing/page-names/views/task-runner/task-runner.ts). What it read as page globals it imports (R23):
// the app's state and elements (app/shell/state.ts), setActiveSession,
// refreshSidebar, the utils, the viewers and the project page's hooks; the task
// log on screen is this module's (activeTaskView(), and the page variable bound
// to it). The project helpers' findTreeProject and taskPseudoProject are read when
// called (projectHelpers()).
//
// The task log's xterm is the task's own terminal, not a session's (task-log-view.ts):
// it is made when the log is first shown, kept in taskLogViews while it is on screen,
// and taken down when the log is left; main keeps the output it shows again.
import { createElement } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { terminalContrast, terminalTheme } from '../../terminal/terminal-themes';
import { createTerminalZoomAddon, terminalFontSize, terminalInitialRows } from '../../terminal/terminal-zoom';
import { platformIsMac } from '../../terminal/terminal-manager';
import { pageGpu } from '../../terminal/terminal-gpu';
import { mountIsland, unmountIsland } from '../../app/mount';
import { closeOnMenu } from '../../ui/context-menu';
import { placeOverlay } from '../../ui/overlay-target';
import { listenOnBothWindows, listenOnThisWindow, queryAllInPage } from '../sidebar/owner-document';
import { setActiveSession } from '../../app/shell/core';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { app, el } from '../../app/shell/state';
import { shortProjectPath } from '../../ui/utils';
import { hideViewerPanels } from '../plans/controller';
import { projectHelpers } from '../projects/helpers-island';
import { onTaskLogShown } from '../project-page/routing';
import { updateProjectTaskIndicators } from '../projects/list-rows';
import { disposeTaskLog, fitTaskLog, gpuId, keepTaskLog, taskLogViews, taskViewKey, writeTaskOutput } from './task-log-view';
import type { TaskLogEntry } from './task-log-view';
import { TaskPopoverBody } from './TaskPopover';
import type { PopoverActions } from './TaskPopover';
import { runningTaskCount, taskStateText } from './model';
import type { ProjectTask, TaskListing, TaskProject, TaskRun } from './model';

export { fitTaskLog, taskLogViews, taskViewKey } from './task-log-view';
export { runningTaskCount, taskStateText } from './model';
export type { ProjectTask, TaskListing, TaskProject, TaskRun } from './model';

/** The project helpers' findTreeProject and taskPseudoProject (a page without them has none: the guards keep what the calls did). */
const helpers = (): { findTreeProject?(id: string | null | undefined): unknown; taskPseudoProject?(node: unknown): TaskProject } =>
  projectHelpers() as unknown as { findTreeProject?(id: string | null | undefined): unknown; taskPseudoProject?(node: unknown): TaskProject };

/** The task log on screen, kept in the page's activeTaskView (sidebar, overview and tiles read it). */
interface ActiveTaskView { projectPath: string; label: string }
/** The popover on screen, kept in the page's openTaskPopover. */
interface OpenTaskPopover {
  projectPath: string;
  element: HTMLElement;
  anchor: HTMLElement;
  projectPaths: string[] | null;
  projectId: string | null;
}
// Both were page variables of the classic script (the tests' page names: taskRunnerPageVariables).
let taskView: ActiveTaskView | null = null;
let taskPopover: OpenTaskPopover | null = null;

/** The module's variables, read and set by whoever replaces them (the page variables activeTaskView and openTaskPopover of a test's world). */
export const taskRunnerPageVariables = {
  activeTaskView: { get: (): ActiveTaskView | null => taskView, set: (value: ActiveTaskView | null): void => { taskView = value; } },
  openTaskPopover: { get: (): OpenTaskPopover | null => taskPopover, set: (value: OpenTaskPopover | null): void => { taskPopover = value; } },
};

/** The task log on screen (sidebar, overview, tiles and the shell read it), or null. */
export function activeTaskView(): ActiveTaskView | null {
  return taskView;
}

/** The task log on screen, or none (the project page reads it by import). */
export function taskViewOnScreen(): ActiveTaskView | null { return taskView; }

// Every folder's tasks by path, including folders that only a project knows
// about (attached folders and project roots with no sessions of their own).
// The Projects tab builds its combined task menu from this.
export const tasksByPath = new Map<string, { tasks: ProjectTask[]; error: string | null; hasTaskFile: boolean }>();

const projectLists = (): TaskProject[][] => [app.cachedProjects, app.cachedAllProjects] as TaskProject[][];

export function findProject(projectPath: string): TaskProject | null {
  for (const projects of projectLists()) {
    const project = projects.find(item => item.projectPath === projectPath);
    if (project) return project;
  }
  const entry = tasksByPath.get(projectPath);
  if (entry) return { projectPath, tasks: entry.tasks, taskError: entry.error, hasTaskFile: entry.hasTaskFile };
  return null;
}

export async function hydrateProjectTasks(projectLists: TaskProject[][], extraPaths: string[] = []): Promise<void> {
  const projects = projectLists.flat();
  const paths = [...new Set([...projects.map(project => project.projectPath), ...extraPaths])];
  if (!paths.length) return;
  let results: Record<string, TaskListing | undefined>;
  try { results = (await window.api.listTasksForProjects(paths)) as Record<string, TaskListing | undefined>; } catch { return; }
  for (const p of paths) {
    const result = results[p] || { tasks: [], error: null, hasTaskFile: false };
    tasksByPath.set(p, { tasks: result.tasks || [], error: result.error || null, hasTaskFile: !!result.hasTaskFile });
  }
  for (const project of projects) {
    const result = results[project.projectPath] || { tasks: [], error: null, hasTaskFile: false };
    project.tasks = result.tasks || [];
    project.taskError = result.error || null;
    project.hasTaskFile = !!result.hasTaskFile;
  }
}

export function createProjectTaskButton(project: TaskProject, worktree = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = `project-task-btn${worktree ? ' worktree-task-btn' : ''}`;
  button.dataset.projectPath = project.projectPath;
  // A project's button spans several folders; remember them so a change in any
  // one of them refreshes the badge (updateProjectTaskButtons).
  if (Array.isArray(project.projectPaths)) button.dataset.projectPaths = project.projectPaths.join('\n');
  button.title = project.taskError ? 'Task file has an error' : 'Run project task';
  button.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.8a1 1 0 0 1 1.52-.85l8 5.2a1 1 0 0 1 0 1.7l-8 5.2A1 1 0 0 1 4 13.2V2.8Z"/></svg>
    <span class="project-task-count"></span>`;
  updateTaskButton(button, project);
  return button;
}

export function updateTaskButton(button: HTMLElement, project: TaskProject | null | undefined): void {
  const count = runningTaskCount(project);
  button.classList.toggle('running', count > 0);
  button.classList.toggle('error', !!project?.taskError);
  const badge = button.querySelector<HTMLElement>('.project-task-count');
  if (badge) {
    badge.textContent = count ? String(count) : '';
    badge.style.display = count ? '' : 'none';
  }
  button.title = project?.taskError
    ? project.taskError
    : (count
      ? `${count} task${count === 1 ? '' : 's'} running`
      : (project?.hasTaskFile ? 'Run project task' : 'Set up project tasks'));
}

export function updateProjectTaskButtons(projectPath: string): void {
  const project = findProject(projectPath);
  queryAllInPage<HTMLElement>('.project-task-btn').forEach(button => {
    if (button.dataset.projectPaths) {
      // Projects tab: the button is a union over several folders.
      if (!button.dataset.projectPaths.split('\n').includes(projectPath)) return;
      if (typeof helpers().findTreeProject !== 'function' || typeof helpers().taskPseudoProject !== 'function') return;
      const node = helpers().findTreeProject!(button.dataset.projectId);
      if (node) updateTaskButton(button, helpers().taskPseudoProject!(node));
      return;
    }
    if (button.dataset.projectPath === projectPath) updateTaskButton(button, project);
  });
  updateProjectTaskIndicators(projectPath);
}

export function closeTaskPopover(): void {
  const popover = taskPopover;
  popover?.element.remove();
  // The popover's React root goes with it (the node is already out of the page).
  if (popover) unmountIsland(popover.element);
  taskPopover = null;
}

// What the popover's buttons call: the functions of this module, by the names
// the page knows them under.
const popoverActions: PopoverActions = {
  closeTaskPopover: () => closeTaskPopover(),
  showTaskLog: (projectPath, label) => showTaskLog(projectPath, label),
  runProjectTask: (projectPath, label, options) => runProjectTask(projectPath, label, options),
  restartProjectTask: (projectPath, label, options) => restartProjectTask(projectPath, label, options),
};

let popoverRender = 0;

export function renderTaskPopover(project: TaskProject, popover: HTMLElement): void {
  // The popover scrolls, and every task state change rebuilds it. Keep the
  // offset so starting a task near the bottom does not jump to the top.
  const scrollTop = popover.scrollTop;
  // A new key each time replaces every node, as replaceChildren did.
  mountIsland(popover, createElement(TaskPopoverBody, { key: ++popoverRender, project, actions: popoverActions }), { sync: true });
  if (!project.taskError && (project.tasks || []).length) popover.scrollTop = scrollTop;
}

export function showTaskPopover(project: TaskProject, anchor: HTMLElement): void {
  closeTaskPopover();
  const popover = document.createElement('div');
  popover.className = 'task-popover';
  placeOverlay(popover, 'menu');
  renderTaskPopover(project, popover);

  const view = popover.ownerDocument?.defaultView || window;
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(320, view.innerWidth - 16);
  popover.style.width = `${width}px`;
  const left = Math.max(8, Math.min(rect.right - width, view.innerWidth - width - 8));
  let top = rect.bottom + 6;
  if (top + popover.offsetHeight > view.innerHeight - 8) top = Math.max(8, rect.top - popover.offsetHeight - 6);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  taskPopover = {
    projectPath: project.projectPath, element: popover, anchor,
    projectPaths: project.projectPaths || null, projectId: project.id || null,
  };
  setTimeout(() => listenForTaskPopoverDismiss(), 0);
}

/** The next press, in either window (once across both), closes the popover unless it is on it. */
function listenForTaskPopoverDismiss(): void {
  listenOnBothWindows('document', 'pointerdown', dismissTaskPopover, { once: true });
}

export function dismissTaskPopover(event: Event): void {
  if (taskPopover?.element.contains(event.target as Node) || taskPopover?.anchor.contains(event.target as Node)) {
    listenForTaskPopoverDismiss();
    return;
  }
  closeTaskPopover();
}

export function createTaskLogView(projectPath: string, label: string): TaskLogEntry {
  const key = taskViewKey(projectPath, label);
  const existing = taskLogViews.get(key);
  if (existing) return existing;

  const container = document.createElement('div');
  container.className = 'terminal-container task-log-container';
  el('terminalsEl').appendChild(container);
  const terminal = new Terminal({
    fontSize: terminalFontSize(),
    rows: terminalInitialRows(),
    fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', Menlo, monospace",
    theme: terminalTheme(),
    minimumContrastRatio: terminalContrast(),
    cursorBlink: false,
    scrollback: 10000,
    convertEol: true,
    allowProposedApi: true,
    macOptionClickForcesSelection: true,
  });
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  terminal.loadAddon(new WebLinksAddon((_event, url) => { void window.api.openExternal(url); }));
  terminal.loadAddon(new UnicodeGraphemesAddon());
  terminal.unicode.activeVersion = '15';
  terminal.open(container);
  container.style.backgroundColor = terminalTheme().background as string;
  // WebGL only while the log is on screen and within the page's budget (after terminal.open(): it needs the attached DOM).
  pageGpu()?.register(gpuId(key), terminal, container);

  terminal.onData(data => window.api.sendTaskInput(projectPath, label, data));
  terminal.onResize(({ cols, rows }) => window.api.resizeTask(projectPath, label, cols, rows));
  const isMac = platformIsMac(); // what the page global isMac was
  const entry: TaskLogEntry = {
    key, projectPath, label, terminal, fitAddon, element: container,
    loading: false, outputMirror: '', queued: [],
  };
  keepTaskLog(entry);
  terminal.loadAddon(createTerminalZoomAddon(entry, { mac: isMac }));
  return entry;
}

export function updateTaskHeader(run: TaskRun | null | undefined): void {
  if (!taskView || !run) return;
  if (run.projectPath !== taskView.projectPath || run.label !== taskView.label) return;
  el('terminalHeaderStatus').className = run.running ? 'running' : (run.state === 'failed' ? 'failed' : 'stopped');
  el('terminalHeaderStatus').textContent = taskStateText(run) || 'Ready';
  el('terminalStopBtn').style.display = run.running ? '' : 'none';
  const restartButton = document.getElementById('terminal-restart-task-btn');
  if (restartButton) restartButton.style.display = '';
}

/** The page for a log: the session panes give way to it, and the header says which task it is and where it runs. */
function showLogHeader(projectPath: string, label: string): void {
  setActiveSession(null);
  queryAllInPage('.session-item.active').forEach(item => item.classList.remove('active'));
  document.querySelectorAll('.terminal-container').forEach(element => element.classList.remove('visible'));
  // Inside a project the log opens beside the session pane, not over it.
  hideViewerPanels();
  onTaskLogShown();
  el('placeholder').style.display = 'none';
  el('gridViewer').style.display = 'none';
  el('terminalHeader').style.display = '';
  el('terminalHeaderName').textContent = label;
  el('terminalHeaderId').textContent = shortProjectPath(projectPath);
  el('terminalHeaderShell').textContent = 'Task';
  el('terminalHeaderShell').style.display = '';
  const ptyTitle = document.getElementById('terminal-header-pty-title');
  if (ptyTitle) ptyTitle.style.display = 'none';
}

/** Shows what main kept of a task's output, unless the log already shows it, with what came while it was asked for. */
function writeRetainedOutput(entry: TaskLogEntry, run: TaskRun): void {
  const queued = entry.queued.join('');
  let retainedOutput = run.output || '';
  if (queued && !retainedOutput.endsWith(queued)) retainedOutput += queued;
  if (entry.outputMirror !== retainedOutput) {
    entry.terminal.reset();
    entry.terminal.write(retainedOutput);
    entry.outputMirror = retainedOutput;
  }
}

/** Asks main for the task's run and shows its output in the log; the run, or null when main has none. */
async function loadRetainedOutput(entry: TaskLogEntry): Promise<TaskRun | null> {
  const { projectPath, label } = entry;
  entry.loading = true;
  entry.queued = [];
  let run: TaskRun | null = null;
  try {
    run = (await window.api.getTaskRun(projectPath, label)) as TaskRun | null;
  } catch (error) {
    run = {
      projectPath, label, state: 'failed', running: false,
      output: `\r\n[Could not load retained task output: ${(error as Error).message}]\r\n`,
    };
  }
  // A log that was left while it loaded has no terminal any more: there is nothing to write to.
  if (run && taskLogViews.get(entry.key) === entry) writeRetainedOutput(entry, run);
  entry.queued = [];
  entry.loading = false;
  return run;
}

export async function showTaskLog(projectPath: string, label: string): Promise<void> {
  const entry = createTaskLogView(projectPath, label);
  const previous = taskView;
  taskView = { projectPath, label };
  // Another log on screen is replaced by this one: its terminal goes, and main keeps what it showed.
  if (previous && taskViewKey(previous.projectPath, previous.label) !== entry.key) disposeTaskLog(taskViewKey(previous.projectPath, previous.label));
  sessionStorage.setItem('activeTaskView', JSON.stringify(taskView));
  showLogHeader(projectPath, label);
  entry.element.classList.add('visible');
  entry.terminal.focus();
  fitTaskLog(entry);
  const run = await loadRetainedOutput(entry);
  updateTaskHeader(run || { projectPath, label, state: 'idle', running: false });
}

export function leaveTaskLogView(): void {
  if (taskView) disposeTaskLog(taskViewKey(taskView.projectPath, taskView.label));
  taskView = null;
  sessionStorage.removeItem('activeTaskView');
  const restartButton = document.getElementById('terminal-restart-task-btn');
  if (restartButton) restartButton.style.display = 'none';
}

export async function runProjectTask(projectPath: string, label: string, { showLog = true }: { showLog?: boolean } = {}): Promise<void> {
  const run = (await window.api.startTask(projectPath, label)) as TaskRun;
  applyTaskRun(run);
  if (!showLog) return;
  await showTaskLog(projectPath, label);
  if (run.error && !run.running) {
    const entry = taskLogViews.get(taskViewKey(projectPath, label));
    if (entry && !(run.output || '').includes(run.error)) entry.terminal.write(`\r\nTask failed: ${run.error}\r\n`);
  }
}

export async function restartProjectTask(projectPath: string, label: string, { showLog = true }: { showLog?: boolean } = {}): Promise<void> {
  const entry = taskLogViews.get(taskViewKey(projectPath, label));
  if (entry) {
    entry.terminal.reset();
    entry.outputMirror = '';
    entry.loading = false;
    entry.queued = [];
  }
  const run = (await window.api.restartTask(projectPath, label)) as TaskRun | null;
  if (run) applyTaskRun(run);
  if (showLog) await showTaskLog(projectPath, label);
}

export function applyTaskRun(run: TaskRun | null | undefined): void {
  if (!run?.projectPath || !run.label) return;
  for (const projects of projectLists()) {
    const project = projects.find(item => item.projectPath === run.projectPath);
    const task = project?.tasks?.find(item => item.label === run.label);
    if (task) task.run = run;
  }
  const byPath = tasksByPath.get(run.projectPath)?.tasks?.find(item => item.label === run.label);
  if (byPath) byPath.run = run;
  updateProjectTaskButtons(run.projectPath);
  updateTaskHeader(run);
  if (taskPopover?.projectPaths?.includes(run.projectPath)) {
    const node = typeof helpers().findTreeProject === 'function' ? helpers().findTreeProject!(taskPopover.projectId) : null;
    if (node && typeof helpers().taskPseudoProject === 'function') renderTaskPopover(helpers().taskPseudoProject!(node), taskPopover.element);
  } else if (taskPopover?.projectPath === run.projectPath) {
    const project = findProject(run.projectPath);
    if (project) renderTaskPopover(project, taskPopover.element);
  }
}

export async function restoreActiveTaskView(): Promise<void> {
  if (app.activeSessionId) return;
  let saved: { projectPath?: string; label?: string } | null | undefined;
  try { saved = JSON.parse(sessionStorage.getItem('activeTaskView') || 'null'); } catch {}
  if (!saved?.projectPath || !saved.label) return;
  const project = findProject(saved.projectPath);
  if (project?.tasks?.some(task => task.label === saved.label)) {
    await showTaskLog(saved.projectPath, saved.label);
  }
}

/**
 * Subscribes to the main process's task events and listens to the header's Stop and Restart
 * buttons and to the window's resize, as the classic script did when it ran.
 */
export function installTaskRunner(): void {
  // A menu that opens closes the task popover (ui/context-menu).
  closeOnMenu(() => closeTaskPopover());

  // The pages always have the preload's api; the islands bundle loaded without it (its own test) skips these.
  if (window.api) {
    window.api.onTaskOutput((projectPath, label, data) => {
      const entry = taskLogViews.get(taskViewKey(projectPath as string, label as string));
      if (!entry) return;
      if (entry.loading) entry.queued.push(data as string);
      else writeTaskOutput(entry, data as string);
    });

    window.api.onTaskStateChanged(run => applyTaskRun(run as TaskRun));

    window.api.onProjectTasksChanged(async projectPath => {
      let result: TaskListing;
      try { result = (await window.api.listProjectTasks(projectPath)) as TaskListing; } catch { return; }
      tasksByPath.set(projectPath as string, { tasks: result.tasks || [], error: result.error || null, hasTaskFile: !!result.hasTaskFile });
      for (const projects of projectLists()) {
        const project = projects.find(item => item.projectPath === projectPath);
        if (!project) continue;
        project.tasks = result.tasks || [];
        project.taskError = result.error || null;
        project.hasTaskFile = !!result.hasTaskFile;
      }
      closeTaskPopover();
      refreshSidebar();
    });
  }

  document.getElementById('terminal-stop-btn')?.addEventListener('click', async () => {
    if (!taskView) return;
    const { projectPath, label } = taskView;
    const result = (await window.api.stopTask(projectPath, label)) as { ok?: boolean };
    if (result.ok) {
      const run = (await window.api.getTaskRun(projectPath, label)) as TaskRun | null;
      applyTaskRun(run);
    }
  });

  document.getElementById('terminal-restart-task-btn')?.addEventListener('click', async () => {
    if (!taskView) return;
    const { projectPath, label } = taskView;
    await restartProjectTask(projectPath, label);
  });

  // Added before the sidebar bridge exists (installSidebarWindow runs last), so it never heard the sidebar's window: kept that way.
  listenOnThisWindow('window', 'resize', () => {
    if (!taskView) return;
    const entry = taskLogViews.get(taskViewKey(taskView.projectPath, taskView.label));
    if (entry) fitTaskLog(entry);
  });
}

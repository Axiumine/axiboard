// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The task runner's log side: the log terminal of a task, the header, run / restart / stop, the saved view, and the
// listeners installTaskRunner adds (task output, state, task file changes, the header's buttons, the window's resize).
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { functionOf } from '../../../../testing/git-graph/kit';
import { partly } from '../../../../testing/stand-in';

const h = vi.hoisted(() => {
  class FakeAddon { activate = vi.fn(); dispose = vi.fn(); }
  const state = { dims: { cols: 90, rows: 30 } as { cols: number; rows: number } | null, fitThrows: false };
  class FitAddon extends FakeAddon {
    proposeDimensions = vi.fn(() => state.dims);
    fit = vi.fn(() => { if (state.fitThrows) throw new Error('hidden'); });
  }
  class WebLinksAddon extends FakeAddon {
    open: (event: unknown, url: string) => void;
    constructor(open: (event: unknown, url: string) => void) { super(); this.open = open; }
  }
  class UnicodeGraphemesAddon extends FakeAddon {}
  class Terminal {
    unicode = { activeVersion: '' };
    addons: object[] = [];
    data: ((data: string) => void) | null = null;
    resized: ((size: { cols: number; rows: number }) => void) | null = null;
    open = vi.fn(); write = vi.fn<(data: string) => void>(); reset = vi.fn(); focus = vi.fn(); resize = vi.fn(); scrollToBottom = vi.fn(); dispose = vi.fn();
    options: Record<string, unknown>;
    constructor(options: Record<string, unknown>) { this.options = options; terminals.push(this); }
    loadAddon(addon: { activate?: (terminal: unknown) => void }) { this.addons.push(addon); addon.activate?.(this); }
    onData(fn: (data: string) => void) { this.data = fn; }
    onResize(fn: (size: { cols: number; rows: number }) => void) { this.resized = fn; }
  }
  const terminals: Terminal[] = [];
  const gpu = { register: vi.fn(), unregister: vi.fn(), present: true };
  return { FakeAddon, FitAddon, WebLinksAddon, UnicodeGraphemesAddon, Terminal, terminals, state, gpu, zoom: [] as unknown[] };
});
vi.mock('@xterm/xterm', () => ({ Terminal: h.Terminal }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: h.FitAddon }));
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: h.WebLinksAddon }));
vi.mock('@xterm/addon-unicode-graphemes', () => ({ UnicodeGraphemesAddon: h.UnicodeGraphemesAddon }));
vi.mock('../../terminal/terminal-themes', () => ({ terminalTheme: () => ({ background: '#101010' }), terminalContrast: () => 4.5 }));
vi.mock('../../terminal/terminal-zoom', () => ({
  terminalFontSize: () => 13,
  terminalInitialRows: () => 24,
  createTerminalZoomAddon: (entry: unknown, options: unknown) => { h.zoom.push([entry, options]); return { activate() {}, dispose() {} }; },
}));
vi.mock('../../terminal/terminal-manager', () => ({ platformIsMac: () => true }));
vi.mock('../../terminal/terminal-gpu', () => ({ pageGpu: () => (h.gpu.present ? h.gpu : undefined) }));
vi.mock('../../app/shell/core', () => ({ setActiveSession: vi.fn() }));
vi.mock('../../app/shell/sidebar-controls', () => ({ refreshSidebar: vi.fn() }));
vi.mock('../plans/controller', () => ({ hideViewerPanels: vi.fn() }));
vi.mock('../project-page/routing', () => ({ onTaskLogShown: vi.fn() }));
vi.mock('../projects/list-rows', () => ({ updateProjectTaskIndicators: vi.fn() }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({}) }));

import { setActiveSession } from '../../app/shell/core';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { hideViewerPanels } from '../plans/controller';
import { onTaskLogShown } from '../project-page/routing';
import { app } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import {
  closeTaskPopover, createTaskLogView, fitTaskLog, installTaskRunner, leaveTaskLogView, restartProjectTask,
  restoreActiveTaskView, runProjectTask, showTaskLog, showTaskPopover, taskLogViews, taskRunnerPageVariables,
  taskViewKey, tasksByPath, updateTaskHeader,
} from './task-runner';
import type { TaskProject } from './task-runner';

/** The value, or a failure that says it is missing. */
function got<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
}

const API_NAMES = ['openExternal', 'sendTaskInput', 'resizeTask', 'getTaskRun', 'startTask', 'restartTask', 'stopTask', 'stopAllTasks',
  'listProjectTasks', 'onTaskOutput', 'onTaskStateChanged', 'onProjectTasksChanged'] as const;
type Api = Record<(typeof API_NAMES)[number], Mock<(...args: unknown[]) => unknown>>;
const api = partly<Api>({});
const SKELETON = `<div id="terminals"></div><div id="placeholder"></div><div id="grid-viewer"></div>
  <div id="terminal-header"><span id="terminal-header-name"></span><span id="terminal-header-id"></span>
  <span id="terminal-header-status"></span><span id="terminal-header-shell"></span>
  <span id="terminal-header-pty-title"></span><button id="terminal-stop-btn"></button><button id="terminal-restart-task-btn"></button></div>`;
const text = (id: string): string => document.getElementById(id)?.textContent ?? '';
const view = () => taskRunnerPageVariables.activeTaskView.get();
const lastTerminal = () => got(h.terminals.at(-1));
const run = (extra = {}) => ({ projectPath: '/p', label: 'dev', state: 'running', running: true, output: '', ...extra });

beforeEach(() => {
  for (const name of API_NAMES) api[name] = vi.fn<(...args: unknown[]) => unknown>();
  api.getTaskRun.mockResolvedValue(null);
  api.stopTask.mockResolvedValue({ ok: true });
  Object.assign(window, { api });
  h.terminals.length = 0;
  h.zoom.length = 0;
  Object.assign(h.state, { dims: { cols: 90, rows: 30 }, fitThrows: false });
  h.gpu.present = true;
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 1; });
  sessionStorage.clear();
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  app.activeSessionId = null;
  tasksByPath.clear();
  taskLogViews.clear();
  taskRunnerPageVariables.activeTaskView.set(null);
  document.body.replaceChildren(...new DOMParser().parseFromString(SKELETON, 'text/html').body.children);
});
afterEach(() => {
  closeTaskPopover();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('createTaskLogView', () => {
  it('makes one terminal per task, with its add-ons, and gives it back the second time', () => {
    const entry = createTaskLogView('/p', 'dev');
    expect(taskLogViews.get(taskViewKey('/p', 'dev'))).toBe(entry);
    expect(createTaskLogView('/p', 'dev')).toBe(entry);
    expect(h.terminals).toHaveLength(1);
    const terminal = lastTerminal();
    expect(terminal.options).toMatchObject({ fontSize: 13, rows: 24, scrollback: 10000, convertEol: true, cursorBlink: false, minimumContrastRatio: 4.5 });
    expect(terminal.unicode.activeVersion).toBe('15');
    expect(terminal.addons.map(addon => addon.constructor.name)).toEqual(['FitAddon', 'WebLinksAddon', 'UnicodeGraphemesAddon', 'Object']);
    expect(h.gpu.register).toHaveBeenCalledWith(`task:${entry.key}`, terminal, entry.element);
    expect(entry.element.parentElement?.id).toBe('terminals');
    expect(entry.element.className).toBe('terminal-container task-log-container');
    expect(entry.element.style.backgroundColor).not.toBe('');
    expect(terminal.open).toHaveBeenCalledWith(entry.element);
    expect(h.zoom).toEqual([[entry, { mac: true }]]);
  });

  it('opens a link in the browser, and sends typed data and the new size to the task', () => {
    createTaskLogView('/p', 'dev');
    const terminal = lastTerminal();
    const links = got(terminal.addons.find(addon => addon instanceof h.WebLinksAddon));
    links.open({}, 'https://example.test');
    expect(api.openExternal).toHaveBeenCalledWith('https://example.test');
    got(terminal.data)('ls\r');
    expect(api.sendTaskInput).toHaveBeenCalledWith('/p', 'dev', 'ls\r');
    got(terminal.resized)({ cols: 100, rows: 40 });
    expect(api.resizeTask).toHaveBeenCalledWith('/p', 'dev', 100, 40);
  });

  it('has no WebGL of its own: a page without a budget draws without', () => {
    h.gpu.present = false;
    createTaskLogView('/p', 'plain');
    expect(h.gpu.register).not.toHaveBeenCalled();
    expect(lastTerminal().addons).toHaveLength(4);
  });
});

describe('fitTaskLog', () => {
  it('resizes to the fitted size and follows the output', () => {
    const entry = createTaskLogView('/p', 'dev');
    fitTaskLog(entry);
    expect(lastTerminal().resize).toHaveBeenCalledWith(90, 30);
    expect(lastTerminal().scrollToBottom).toHaveBeenCalledTimes(1);
  });

  it('fits by itself when the proposed size has no room, and ignores a terminal that cannot fit', () => {
    const entry = createTaskLogView('/p', 'dev');
    h.state.dims = { cols: 90, rows: 1 };
    fitTaskLog(entry);
    h.state.dims = null;
    fitTaskLog(entry);
    expect(entry.fitAddon.fit).toHaveBeenCalledTimes(2);
    expect(lastTerminal().resize).not.toHaveBeenCalled();
    h.state.fitThrows = true;
    expect(() => fitTaskLog(entry)).not.toThrow();
    expect(lastTerminal().scrollToBottom).toHaveBeenCalledTimes(2);
  });
});

describe('updateTaskHeader', () => {
  it('does nothing without a log on screen, a run, or for the run of another task', () => {
    updateTaskHeader(run());
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    updateTaskHeader(null);
    updateTaskHeader(run({ projectPath: '/q' }));
    updateTaskHeader(run({ label: 'other' }));
    expect(text('terminal-header-status')).toBe('');
  });

  it('says how the task is: running, failed, stopped, or ready', () => {
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    const stop = got(document.getElementById('terminal-stop-btn'));
    updateTaskHeader(run());
    expect([text('terminal-header-status'), got(document.getElementById('terminal-header-status')).className, stop.style.display]).toEqual(['Running', 'running', '']);
    updateTaskHeader(run({ state: 'failed', running: false, exitCode: 2 }));
    expect([text('terminal-header-status'), got(document.getElementById('terminal-header-status')).className, stop.style.display]).toEqual(['Failed (2)', 'failed', 'none']);
    updateTaskHeader(run({ state: 'stopped', running: false }));
    expect([text('terminal-header-status'), got(document.getElementById('terminal-header-status')).className]).toEqual(['Stopped', 'stopped']);
    updateTaskHeader(run({ state: 'idle', running: false }));
    expect(text('terminal-header-status')).toBe('Ready');
  });

  it('works on a page without the restart button', () => {
    got(document.getElementById('terminal-restart-task-btn')).remove();
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    expect(() => updateTaskHeader(run())).not.toThrow();
  });
});

describe('showTaskLog', () => {
  it('opens the log: header, saved view, retained output and the status of the run', async () => {
    document.body.append(...new DOMParser().parseFromString('<div class="session-item active"></div><div class="terminal-container visible" id="other"></div>', 'text/html').body.children);
    api.getTaskRun.mockResolvedValue(run({ projectPath: '/work/p', output: 'retained\r\n' }));
    await showTaskLog('/work/p', 'dev');
    expect(view()).toEqual({ projectPath: '/work/p', label: 'dev' });
    expect(JSON.parse(got(sessionStorage.getItem('activeTaskView')))).toEqual({ projectPath: '/work/p', label: 'dev' });
    expect(setActiveSession).toHaveBeenCalledWith(null);
    expect(hideViewerPanels).toHaveBeenCalledTimes(1);
    expect(onTaskLogShown).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.session-item.active')).toBeNull();
    expect(got(document.getElementById('other')).classList.contains('visible')).toBe(false);
    expect(got(document.getElementById('placeholder')).style.display).toBe('none');
    expect(got(document.getElementById('terminal-header')).style.display).toBe('');
    expect(got(document.getElementById('terminal-header-pty-title')).style.display).toBe('none');
    expect([text('terminal-header-name'), text('terminal-header-shell'), text('terminal-header-status')]).toEqual(['dev', 'Task', 'Running']);
    const terminal = lastTerminal();
    expect(terminal.focus).toHaveBeenCalledTimes(1);
    expect(terminal.reset).toHaveBeenCalledTimes(1);
    expect(terminal.write).toHaveBeenCalledWith('retained\r\n');
    expect(got(taskLogViews.get(taskViewKey('/work/p', 'dev'))).element.classList.contains('visible')).toBe(true);
  });

  it('does not write what the terminal already shows, and is ready when the task has no run', async () => {
    api.getTaskRun.mockResolvedValue(run({ output: 'same' }));
    await showTaskLog('/p', 'dev');
    expect(lastTerminal().write).toHaveBeenCalledTimes(1);
    await showTaskLog('/p', 'dev');
    expect(lastTerminal().write).toHaveBeenCalledTimes(1);
    api.getTaskRun.mockResolvedValue(null);
    await showTaskLog('/p', 'dev');
    expect(text('terminal-header-status')).toBe('Ready');
  });

  it('says in the log that the retained output could not be loaded, and works without the pty title', async () => {
    got(document.getElementById('terminal-header-pty-title')).remove();
    api.getTaskRun.mockRejectedValue(new Error('gone'));
    await showTaskLog('/p', 'dev');
    expect(lastTerminal().write).toHaveBeenCalledWith('\r\n[Could not load retained task output: gone]\r\n');
    expect(text('terminal-header-status')).toBe('Failed');
  });

  it('adds the output that came while it loaded, unless the run already has it', async () => {
    let finish!: (value: unknown) => void;
    api.getTaskRun.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const loading = showTaskLog('/p', 'dev');
    const entry = got(taskLogViews.get(taskViewKey('/p', 'dev')));
    expect(entry.loading).toBe(true);
    entry.queued.push('tail');
    finish(run({ output: 'head' }));
    await loading;
    expect(lastTerminal().write).toHaveBeenCalledWith('headtail');
    expect([entry.loading, entry.queued, entry.outputMirror]).toEqual([false, [], 'headtail']);
    api.getTaskRun.mockResolvedValue(run({ output: 'headtail' }));
    await showTaskLog('/p', 'dev');
    expect(lastTerminal().write).toHaveBeenCalledTimes(1);
    entry.outputMirror = '';
    entry.queued = [];
    api.getTaskRun.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const again = showTaskLog('/p', 'dev');
    entry.queued.push('tail');
    finish(run({ output: 'ends with tail' }));
    await again;
    expect(lastTerminal().write).toHaveBeenLastCalledWith('ends with tail');
  });

  it('another log replaces the one on screen: its terminal goes, and the same log shown again keeps its own', async () => {
    api.getTaskRun.mockResolvedValue(null);
    await showTaskLog('/p', 'dev');
    const dev = got(taskLogViews.get(taskViewKey('/p', 'dev')));
    await showTaskLog('/p', 'dev');
    expect(dev.terminal.dispose).not.toHaveBeenCalled();
    await showTaskLog('/p', 'build');
    expect(dev.terminal.dispose).toHaveBeenCalledTimes(1);
    expect([...taskLogViews.keys()]).toEqual([taskViewKey('/p', 'build')]);
    await showTaskLog('/p', 'dev');
    expect(lastTerminal()).not.toBe(dev.terminal);
  });

  it('a log that is left while it loads writes nothing to its terminal, which is gone', async () => {
    let finish!: (value: unknown) => void;
    api.getTaskRun.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const loading = showTaskLog('/p', 'dev');
    const entry = got(taskLogViews.get(taskViewKey('/p', 'dev')));
    leaveTaskLogView();
    finish(run({ output: 'late' }));
    await loading;
    expect(entry.terminal.dispose).toHaveBeenCalledTimes(1);
    expect(entry.terminal.write).not.toHaveBeenCalled();
    expect(entry.terminal.reset).not.toHaveBeenCalled();
  });

  it('leaving the log takes its terminal down; it is made again, and shows what main kept, when the log is opened again', async () => {
    api.getTaskRun.mockResolvedValue(run({ output: 'kept by main' }));
    await showTaskLog('/p', 'dev');
    const first = lastTerminal();
    leaveTaskLogView();
    expect(first.dispose).toHaveBeenCalledTimes(1);
    expect(taskLogViews.size).toBe(0);
    await showTaskLog('/p', 'dev');
    expect(lastTerminal()).not.toBe(first);
    expect(lastTerminal().write).toHaveBeenCalledWith('kept by main');
  });

  it('leaving the log forgets it, with or without the restart button', () => {
    sessionStorage.setItem('activeTaskView', '{}');
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    got(document.getElementById('terminal-restart-task-btn')).style.display = '';
    leaveTaskLogView();
    expect([view(), sessionStorage.getItem('activeTaskView'), got(document.getElementById('terminal-restart-task-btn')).style.display]).toEqual([null, null, 'none']);
    got(document.getElementById('terminal-restart-task-btn')).remove();
    expect(() => leaveTaskLogView()).not.toThrow();
  });
});

describe('runProjectTask and restartProjectTask', () => {
  it('starts a task, and opens its log unless asked not to', async () => {
    api.startTask.mockResolvedValue(run());
    await runProjectTask('/p', 'dev', { showLog: false });
    expect(api.startTask).toHaveBeenCalledWith('/p', 'dev');
    expect(view()).toBeNull();
    await runProjectTask('/p', 'dev');
    expect(view()).toEqual({ projectPath: '/p', label: 'dev' });
  });

  it('writes why a task did not start in its log, when the log does not say it already', async () => {
    api.startTask.mockResolvedValue(run({ running: false, state: 'failed', error: 'spawn ENOENT' }));
    await runProjectTask('/p', 'dev');
    expect(lastTerminal().write).toHaveBeenCalledWith('\r\nTask failed: spawn ENOENT\r\n');
    lastTerminal().write.mockClear();
    api.getTaskRun.mockResolvedValue(run({ output: 'spawn ENOENT' }));
    api.startTask.mockResolvedValue(run({ running: false, state: 'failed', error: 'spawn ENOENT', output: 'spawn ENOENT' }));
    await runProjectTask('/p', 'dev');
    expect(lastTerminal().write).not.toHaveBeenCalledWith('\r\nTask failed: spawn ENOENT\r\n');
  });

  it('restarts a task: its terminal is emptied first, and its log opens by default', async () => {
    const entry = createTaskLogView('/p', 'dev');
    Object.assign(entry, { outputMirror: 'old', loading: true, queued: ['x'] });
    api.restartTask.mockResolvedValue(run());
    expect(await restartProjectTask('/p', 'dev', { showLog: false })).toEqual(run());
    expect(lastTerminal().reset).toHaveBeenCalledTimes(1);
    expect([entry.outputMirror, entry.loading, entry.queued]).toEqual(['', false, []]);
    expect(view()).toBeNull();
    await restartProjectTask('/p', 'dev');
    expect(view()).toEqual({ projectPath: '/p', label: 'dev' });
  });

  it('restarts a task that has no log yet, and one the main process has no run for', async () => {
    api.restartTask.mockResolvedValue(null);
    expect(await restartProjectTask('/q', 'other', { showLog: false })).toBeNull();
    expect(api.restartTask).toHaveBeenCalledWith('/q', 'other');
    expect(h.terminals).toHaveLength(0);
  });
});

describe('restoreActiveTaskView', () => {
  const projectWith = (label: string): TaskProject => ({ projectPath: '/p', tasks: [{ label }] });

  it('opens the log that was open, when its task is still there', async () => {
    Object.assign(app, { cachedProjects: [projectWith('dev')] });
    sessionStorage.setItem('activeTaskView', JSON.stringify({ projectPath: '/p', label: 'dev' }));
    await restoreActiveTaskView();
    expect(view()).toEqual({ projectPath: '/p', label: 'dev' });
  });

  it('does nothing in a session, without a saved view, with a broken or incomplete one, or for a task that is gone', async () => {
    Object.assign(app, { cachedProjects: [projectWith('dev')] });
    sessionStorage.setItem('activeTaskView', JSON.stringify({ projectPath: '/p', label: 'dev' }));
    app.activeSessionId = 'sess-1';
    await restoreActiveTaskView();
    app.activeSessionId = null;
    sessionStorage.removeItem('activeTaskView');
    await restoreActiveTaskView();
    sessionStorage.setItem('activeTaskView', '{not json');
    await restoreActiveTaskView();
    sessionStorage.setItem('activeTaskView', JSON.stringify({ projectPath: '/p' }));
    await restoreActiveTaskView();
    sessionStorage.setItem('activeTaskView', JSON.stringify({ projectPath: '/p', label: 'gone' }));
    await restoreActiveTaskView();
    sessionStorage.setItem('activeTaskView', JSON.stringify({ projectPath: '/nowhere', label: 'dev' }));
    await restoreActiveTaskView();
    expect(view()).toBeNull();
  });
});

describe('the popover buttons', () => {
  it('run, restart and show the log through the task runner', async () => {
    api.startTask.mockResolvedValue(run());
    api.restartTask.mockResolvedValue(run({ label: 'done' }));
    const project: TaskProject = { projectPath: '/p', tasks: [{ label: 'new' }, { label: 'done', run: { state: 'exited', exitCode: 0 } }] };
    showTaskPopover(project, document.body);
    fireEvent.click(screen.getByTitle('Run new'));
    await waitFor(() => expect(api.startTask).toHaveBeenCalledWith('/p', 'new'));
    fireEvent.click(screen.getByTitle('Run done'));
    await waitFor(() => expect(api.restartTask).toHaveBeenCalledWith('/p', 'done'));
    fireEvent.click(got(document.querySelector('.task-popover-row[data-task-label="done"]')));
    await waitFor(() => expect(view()).toEqual({ projectPath: '/p', label: 'done' }));
    expect(document.querySelector('.task-popover')).toBeNull();
  });
});

describe('installTaskRunner', () => {
  const handler = (name: keyof Api) => functionOf(api[name].mock.calls.at(-1), '0');

  it('closes the popover when a menu opens', () => {
    installTaskRunner();
    showTaskPopover({ projectPath: '/p', tasks: [] }, document.body);
    showContextMenu([{ label: 'Item' }]);
    expect(document.querySelector('.task-popover')).toBeNull();
    document.querySelector('.ctx-menu')?.remove();
  });

  it('does not hear the main process on a page without the preload api', () => {
    Reflect.deleteProperty(window, 'api');
    expect(() => installTaskRunner()).not.toThrow();
  });

  it('writes the output of a task, or queues it while its log loads, and ignores a task without a log', () => {
    installTaskRunner();
    handler('onTaskOutput')('/p', 'nothing', 'x');
    const entry = createTaskLogView('/p', 'dev');
    handler('onTaskOutput')('/p', 'dev', 'one');
    expect([entry.outputMirror, lastTerminal().write.mock.calls]).toEqual(['one', [['one']]]);
    entry.loading = true;
    handler('onTaskOutput')('/p', 'dev', 'two');
    expect([entry.queued, entry.outputMirror, lastTerminal().write.mock.calls.length]).toEqual([['two'], 'one', 1]);
  });

  it('applies the state a task changes to', () => {
    installTaskRunner();
    const listed: TaskProject[] = [{ projectPath: '/p', tasks: [{ label: 'dev' }] }];
    Object.assign(app, { cachedProjects: listed });
    handler('onTaskStateChanged')(run());
    expect(listed.at(0)?.tasks?.at(0)?.run?.running).toBe(true);
  });

  it('reads a changed task file again: the lists, the open popover and the sidebar', async () => {
    installTaskRunner();
    const known: TaskProject = { projectPath: '/p', tasks: [] };
    Object.assign(app, { cachedProjects: [known], cachedAllProjects: [{ projectPath: '/z' }] });
    showTaskPopover(known, document.body);
    api.listProjectTasks.mockResolvedValue({ tasks: [{ label: 'new' }], error: 'warn', hasTaskFile: true });
    await handler('onProjectTasksChanged')('/p');
    expect(known).toMatchObject({ tasks: [{ label: 'new' }], taskError: 'warn', hasTaskFile: true });
    expect(tasksByPath.get('/p')).toEqual({ tasks: [{ label: 'new' }], error: 'warn', hasTaskFile: true });
    expect(document.querySelector('.task-popover')).toBeNull();
    expect(refreshSidebar).toHaveBeenCalledTimes(1);
    api.listProjectTasks.mockResolvedValue({});
    await handler('onProjectTasksChanged')('/p');
    expect(known).toMatchObject({ tasks: [], taskError: null, hasTaskFile: false });
    api.listProjectTasks.mockRejectedValue(new Error('down'));
    await handler('onProjectTasksChanged')('/p');
    expect(refreshSidebar).toHaveBeenCalledTimes(2);
  });

  it('the header buttons stop and restart the task on screen, and do nothing without one', async () => {
    installTaskRunner();
    api.restartTask.mockResolvedValue(run());
    got(document.getElementById('terminal-stop-btn')).click();
    got(document.getElementById('terminal-restart-task-btn')).click();
    expect(api.stopTask).not.toHaveBeenCalled();
    expect(api.restartTask).not.toHaveBeenCalled();
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    api.getTaskRun.mockResolvedValue(run({ running: false, state: 'stopped' }));
    got(document.getElementById('terminal-stop-btn')).click();
    await waitFor(() => expect(text('terminal-header-status')).toBe('Stopped'));
    api.stopTask.mockResolvedValue({ ok: false });
    api.getTaskRun.mockClear();
    got(document.getElementById('terminal-stop-btn')).click();
    await waitFor(() => expect(api.stopTask).toHaveBeenCalledTimes(2));
    expect(api.getTaskRun).not.toHaveBeenCalled();
    got(document.getElementById('terminal-restart-task-btn')).click();
    await waitFor(() => expect(api.restartTask).toHaveBeenCalledWith('/p', 'dev'));
  });

  it('fits the log on screen when the window resizes', () => {
    installTaskRunner();
    window.dispatchEvent(new Event('resize'));
    expect(h.terminals).toHaveLength(0);
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    window.dispatchEvent(new Event('resize'));
    expect(h.terminals).toHaveLength(0);
    createTaskLogView('/p', 'dev');
    window.dispatchEvent(new Event('resize'));
    expect(lastTerminal().resize).toHaveBeenCalledWith(90, 30);
  });
});

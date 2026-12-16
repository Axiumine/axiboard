// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'fs';
import path from 'path';
import type { FSWatcher } from 'fs';

import { loadProjectTasks, resolveTaskGraph, taskFileForWorkspace } from './task-config';
import type { LoadProjectTasksOptions, NormalizedTask, TaskGraphNode, TaskSource } from './task-config';
import {
  isWslShell,
  quoteArgForShell,
  quoteArgvForShell,
  shellArgs,
  windowsToWslPath,
} from './shell-profiles';
import type { ShellProfile } from './shell-profiles';

// node-pty is native and stays external to the bundle: keep it a runtime require.
const pty = require('node-pty') as typeof import('node-pty');

const MAX_BUFFER_SIZE = 256 * 1024;

/** The part of a pty process the task manager uses (node-pty's IPty has all of it). */
export interface TaskProcess {
  pid?: number;
  onData(listener: (data: string) => void): unknown;
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): unknown;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
}

export interface PtySpawnOptions {
  name: string;
  cols: number;
  rows: number;
  cwd: string;
  env: Record<string, string>;
}

export interface TaskPty {
  spawn(file: string, args: string[], options: PtySpawnOptions): TaskProcess;
}

export interface TaskLogger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  debug?(...args: unknown[]): void;
}

export interface TaskManagerOptions {
  pty?: TaskPty;
  loadProjectTasks?: (projectPath: string, options?: LoadProjectTasksOptions) => NormalizedTask[];
  baseEnv?: NodeJS.ProcessEnv;
  log?: TaskLogger;
  send?: (channel: string, ...args: unknown[]) => void;
  getShellProfile: (projectPath: string) => Pick<ShellProfile, 'path' | 'args'>;
  resolveWorktreeParent?: (projectPath: string) => string | null | undefined;
}

type RunState = 'idle' | 'running' | 'exited' | 'failed' | 'stopped';

interface Run {
  key: string;
  projectPath: string;
  label: string;
  type: string;
  state: RunState;
  outputBuffer: string[];
  outputBufferSize: number;
  subscribers: Set<string>;
  children: Set<string>;
  virtual?: boolean;
  startedAt?: number;
  endedAt?: number | null;
  exitCode?: number | null;
  signal?: number | null;
  error?: string | null;
  stopRequested?: boolean;
  orchestrationPending?: boolean;
  process?: TaskProcess | null;
  exitPromise?: Promise<Run>;
  resolveExit?: ((run: Run) => void) | null;
}

/** A run as the renderer sees it. */
export interface SerializedRun {
  projectPath: string;
  label: string;
  type: string;
  state: RunState;
  running: boolean;
  startedAt?: number;
  endedAt?: number | null;
  exitCode?: number | null;
  signal?: number | null;
  error?: string | null;
  stopRequested: boolean;
  virtual: boolean;
  output?: string;
}

export function taskKey(projectPath: string, label: string): string {
  return `${projectPath}\0${label}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createTaskManager(options: TaskManagerOptions) {
  const runs = new Map<string, Run>();
  const watchers = new Map<string, FSWatcher[]>();
  const spawnPty: TaskPty = options.pty || pty;
  const loadTasks = options.loadProjectTasks || loadProjectTasks;
  const baseEnv = options.baseEnv || process.env;
  const logger: TaskLogger = options.log || console;
  const send = options.send || (() => {});
  // Project worktrees live under <project>/repos/<name>, which the path-shape
  // inference in task-config cannot see; the caller looks their parent up.
  const resolveParent = options.resolveWorktreeParent || (() => null);

  function serializeRun(run: Run | undefined | null, includeOutput = false): SerializedRun | null {
    if (!run) return null;
    const result: SerializedRun = {
      projectPath: run.projectPath,
      label: run.label,
      type: run.type,
      state: run.state,
      running: run.state === 'running',
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      exitCode: run.exitCode,
      signal: run.signal,
      error: run.error,
      stopRequested: !!run.stopRequested,
      virtual: !!run.virtual,
    };
    if (includeOutput) result.output = run.outputBuffer.join('');
    return result;
  }

  function emitState(run: Run): void {
    send('task-state-changed', serializeRun(run));
  }

  function trimBuffer(run: Run): void {
    while (run.outputBufferSize > MAX_BUFFER_SIZE && run.outputBuffer.length > 1) {
      run.outputBufferSize -= Buffer.byteLength(run.outputBuffer.shift() as string);
    }
  }

  function appendOutput(run: Run | undefined, data: unknown, visited = new Set<string>()): void {
    if (!run || visited.has(run.key)) return;
    visited.add(run.key);
    const text = String(data);
    run.outputBuffer.push(text);
    run.outputBufferSize += Buffer.byteLength(text);
    trimBuffer(run);
    send('task-output', run.projectPath, run.label, text);
    for (const subscriberKey of run.subscribers) {
      appendOutput(runs.get(subscriberKey), text, visited);
    }
  }

  function createRun(projectPath: string, task: Pick<NormalizedTask, 'label' | 'type'>): Run {
    const key = taskKey(projectPath, task.label);
    let run = runs.get(key);
    if (!run) {
      run = {
        key,
        projectPath,
        label: task.label,
        type: task.type,
        state: 'idle',
        outputBuffer: [],
        outputBufferSize: 0,
        subscribers: new Set(),
        children: new Set(),
      };
      runs.set(key, run);
    }
    run.type = task.type;
    return run;
  }

  function resetRun(run: Run, { virtual = false }: { virtual?: boolean } = {}): void {
    run.state = 'running';
    run.virtual = virtual;
    run.startedAt = Date.now();
    run.endedAt = null;
    run.exitCode = null;
    run.signal = null;
    run.error = null;
    run.stopRequested = false;
    run.outputBuffer = [];
    run.outputBufferSize = 0;
    run.children = new Set();
    run.orchestrationPending = virtual;
    run.process = null;
    emitState(run);
  }

  function effectiveEnv(task: NormalizedTask): Record<string, string> {
    const env: Record<string, string | null | undefined> = {
      ...baseEnv,
      TERM: baseEnv.TERM || 'xterm-256color',
      COLORTERM: baseEnv.COLORTERM || 'truecolor',
      FORCE_COLOR: baseEnv.FORCE_COLOR || '1',
      ...(task.env || {}),
    };
    const result: Record<string, string> = {};
    for (const [name, value] of Object.entries(env)) {
      if (value === null) continue;
      if (value !== undefined) result[name] = String(value);
    }
    return result;
  }

  function spawnSpec(task: NormalizedTask, projectPath: string): { executable: string; args: string[]; cwd: string } {
    if (!fs.existsSync(task.cwd)) throw new Error(`Task working directory does not exist: ${task.cwd}`);

    // Always launch tasks through the selected login shell. Packaged desktop
    // apps inherit a minimal environment from LaunchServices, while the login
    // shell restores the user's PATH (Homebrew, nvm, pyenv, and similar).
    // Process-task executables and arguments remain individually quoted below,
    // so they do not gain shell-expression semantics.
    const profile = options.getShellProfile(projectPath);
    const shell = profile.path;
    const extraArgs = [...(profile.args || [])];
    let cwd = task.cwd;
    if (isWslShell(shell)) {
      extraArgs.unshift('--cd', windowsToWslPath(cwd));
      // wsl.exe itself needs a Windows cwd.
      cwd = projectPath;
    }
    const executable = task.executable ?? '';
    const taskArgs = task.args ?? [];
    const command = task.type === 'shell'
      ? `${executable}${taskArgs.length ? ` ${quoteArgvForShell(shell, taskArgs)}` : ''}`
      : `${quoteArgForShell(shell, executable)}${taskArgs.length ? ` ${quoteArgvForShell(shell, taskArgs)}` : ''}`;
    return { executable: shell, args: shellArgs(shell, command, extraArgs), cwd };
  }

  function syncCompound(run: Run | undefined): void {
    if (!run?.virtual || run.state !== 'running' || run.orchestrationPending) return;
    const children = [...run.children].map(key => runs.get(key)).filter((child): child is Run => !!child);
    if (children.some(child => child.state === 'running')) return;
    run.endedAt = Date.now();
    if (run.stopRequested || children.some(child => child.state === 'stopped')) run.state = 'stopped';
    else if (children.some(child => child.state === 'failed')) run.state = 'failed'; // finishRun fails every exit but 0
    else run.state = 'exited';
    emitState(run);
  }

  function finishRun(run: Run, exitCode: number | null, signal: number | null | undefined): void {
    const exitDescription = run.stopRequested
      ? 'Task stopped'
      : `Task exited${exitCode == null ? '' : ` with code ${exitCode}`}${signal ? ` (signal ${signal})` : ''}`;
    appendOutput(run, `\r\n[${exitDescription}]\r\n`);
    run.endedAt = Date.now();
    run.exitCode = exitCode;
    run.signal = signal;
    run.process = null;
    run.state = run.stopRequested ? 'stopped' : (exitCode === 0 ? 'exited' : 'failed');
    emitState(run);
    if (run.resolveExit) run.resolveExit(run);
    run.resolveExit = null;
    for (const subscriberKey of run.subscribers) syncCompound(runs.get(subscriberKey));
  }

  function spawnLeaf(run: Run, task: NormalizedTask): Run {
    if (run.state === 'running' && run.process) return run;
    resetRun(run);
    try {
      const spec = spawnSpec(task, run.projectPath);
      logger.info(`[task] ${task.label}: ${spec.executable} ${spec.args.join(' ')}`);
      run.process = spawnPty.spawn(spec.executable, spec.args, {
        name: 'xterm-256color',
        cols: 120,
        rows: 30,
        cwd: spec.cwd,
        env: effectiveEnv(task),
      });
    } catch (error) {
      run.error = messageOf(error);
      appendOutput(run, `\r\nTask failed to start: ${run.error}\r\n`);
      finishRun(run, null, null);
      throw error;
    }
    run.exitPromise = new Promise<Run>(resolve => { run.resolveExit = resolve; });
    run.process.onData(data => appendOutput(run, data));
    run.process.onExit(({ exitCode, signal }) => finishRun(run, exitCode, signal));
    return run;
  }

  async function launchNode(node: TaskGraphNode, rootRun: Run, isRoot = false): Promise<Run> {
    if (rootRun.stopRequested) return rootRun;
    const { task, dependencies } = node;
    if (task.type !== 'compound') {
      const run = isRoot ? rootRun : createRun(rootRun.projectPath, task);
      if (!isRoot) {
        run.subscribers.add(rootRun.key);
        rootRun.children.add(run.key);
        if (run.state === 'running' && run.outputBuffer.length) {
          appendOutput(rootRun, run.outputBuffer.join(''));
        }
      }
      return spawnLeaf(run, task);
    }

    const launchDependency = (dependency: TaskGraphNode) => launchNode(dependency, rootRun, false);
    if (task.dependsOrder === 'sequence') {
      for (const dependency of dependencies) {
        if (rootRun.stopRequested) break;
        const child = await launchDependency(dependency);
        if (!dependency.task.isBackground && child.exitPromise) await child.exitPromise;
      }
    } else {
      await Promise.all(dependencies.map(launchDependency));
    }
    return rootRun;
  }

  function startTask(projectPath: string, label: string): SerializedRun | null {
    const existing = runs.get(taskKey(projectPath, label));
    if (existing?.state === 'running') return serializeRun(existing, true);
    let tasks: NormalizedTask[] | undefined;
    try {
      // Use the same source lookup as the menu, including inherited worktree tasks.
      tasks = loadTasks(projectPath, { parentPath: resolveParent(projectPath) });
      const graph = resolveTaskGraph(tasks, label);

      const rootRun = createRun(projectPath, graph.task);
      resetRun(rootRun, { virtual: graph.task.type === 'compound' });
      Promise.resolve()
        .then(() => launchNode(graph, rootRun, true))
        .catch((error: unknown) => {
          // A root spawn failure was already recorded by spawnLeaf.
          if (rootRun.state === 'failed') return;
          rootRun.error = messageOf(error);
          appendOutput(rootRun, `\r\nTask failed: ${rootRun.error}\r\n`);
          rootRun.state = 'failed';
          rootRun.endedAt = Date.now();
          emitState(rootRun);
        })
        .finally(() => {
          rootRun.orchestrationPending = false;
          syncCompound(rootRun);
        });
      return serializeRun(rootRun, true);
    } catch (error) {
      // Configuration and dependency errors happen before spawning. Retain them
      // just like process output so View log works after the menu is reopened.
      const task = tasks?.find(candidate => candidate.label === label) || { label, type: 'shell' };
      const run = createRun(projectPath, task);
      resetRun(run, { virtual: task.type === 'compound' });
      run.orchestrationPending = false;
      run.error = messageOf(error);
      appendOutput(run, `\r\nTask failed to start: ${run.error}\r\n`);
      finishRun(run, null, null);
      return serializeRun(run, true);
    }
  }

  function stopTask(projectPath: string, label: string): { ok: boolean; error?: string } {
    const run = runs.get(taskKey(projectPath, label));
    if (!run || run.state !== 'running') return { ok: false, error: 'Task is not running' };
    run.stopRequested = true;
    const targets = run.virtual ? [...run.children].map(key => runs.get(key)) : [run];
    for (const target of targets) {
      if (target?.state !== 'running') continue;
      target.stopRequested = true;
      try { target.process?.kill(); } catch (error) { logger.warn(`[task] stop ${target.label}: ${messageOf(error)}`); }
    }
    if (!run.virtual && !run.process) {
      run.state = 'stopped';
      run.endedAt = Date.now();
    }
    if (run.virtual && !targets.some(target => target?.state === 'running')) {
      run.orchestrationPending = false;
      syncCompound(run);
    }
    emitState(run);
    return { ok: true };
  }

  function restartTask(projectPath: string, label: string): SerializedRun | null | { ok: true; restarting: true } {
    const run = runs.get(taskKey(projectPath, label));
    if (run?.state === 'running') {
      stopTask(projectPath, label);
      const waitForExit = run.virtual
        ? Promise.all([...run.children].map(key => runs.get(key)?.exitPromise).filter(Boolean))
        : run.exitPromise;
      Promise.resolve(waitForExit).finally(() => startTask(projectPath, label));
      return { ok: true, restarting: true };
    }
    return startTask(projectPath, label);
  }

  function stopAllTasks(projectPath: string): { ok: true; stopped: number } {
    const activeRuns = [...runs.values()]
      .filter(run => run.projectPath === projectPath && run.state === 'running')
      .sort((a, b) => Number(b.virtual) - Number(a.virtual));
    for (const run of activeRuns) {
      // Stopping a compound marks its children too, so do not kill the same
      // process a second time when those child runs are visited below.
      if (!run.stopRequested && run.state === 'running') stopTask(projectPath, run.label);
    }
    return { ok: true, stopped: activeRuns.length };
  }

  function sendInput(projectPath: string, label: string, data: string): void {
    const run = runs.get(taskKey(projectPath, label));
    const targets = run?.virtual ? [...run.children].map(key => runs.get(key)) : [run];
    for (const target of targets) {
      if (target?.state === 'running') target.process?.write(data);
    }
  }

  function resize(projectPath: string, label: string, cols: number, rows: number): void {
    const run = runs.get(taskKey(projectPath, label));
    const targets = run?.virtual ? [...run.children].map(key => runs.get(key)) : [run];
    for (const target of targets) {
      if (target?.state !== 'running') continue;
      try { target.process?.resize(Math.max(2, cols), Math.max(1, rows)); } catch {}
    }
  }

  function getRun(projectPath: string, label: string): SerializedRun | null {
    return serializeRun(runs.get(taskKey(projectPath, label)), true);
  }

  function ensureWatch(projectPath: string): void {
    if (watchers.has(projectPath)) return;
    const projectWatchers: FSWatcher[] = [];
    if (!fs.existsSync(projectPath)) {
      watchers.set(projectPath, projectWatchers);
      return;
    }
    let timer: NodeJS.Timeout | null = null;
    let watchesVscodeDirectory = false;
    const changed = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        send('project-tasks-changed', projectPath);
      }, 150);
    };
    const vscodeDir = path.join(projectPath, '.vscode');
    const watchVscodeDirectory = () => {
      if (watchesVscodeDirectory || !fs.existsSync(vscodeDir)) return;
      try {
        projectWatchers.push(fs.watch(vscodeDir, (_event, filename) => {
          if (!filename || String(filename) === 'tasks.json') changed();
        }));
        watchesVscodeDirectory = true;
      } catch (error) {
        logger.debug?.(`[task] could not watch ${vscodeDir}: ${messageOf(error)}`);
      }
    };
    try {
      projectWatchers.push(fs.watch(projectPath, (_event, filename) => {
        if (!filename || String(filename) === '.vscode') {
          watchVscodeDirectory();
          changed();
        }
      }));
      watchVscodeDirectory();
      const taskSource = taskFileForWorkspace(projectPath, fs.existsSync, resolveParent(projectPath));
      if (taskSource?.inherited) {
        projectWatchers.push(fs.watch(path.dirname(taskSource.filePath), (_event, filename) => {
          if (!filename || String(filename) === 'tasks.json') changed();
        }));
      }
    } catch (error) {
      logger.debug?.(`[task] could not watch ${projectPath}: ${messageOf(error)}`);
    }
    watchers.set(projectPath, projectWatchers);
  }

  interface ListedTask extends Omit<NormalizedTask, 'env'> {
    taskSource: TaskSource | null;
    env: undefined;
    run: SerializedRun | null;
  }

  function listTasks(projectPath: string): { tasks: ListedTask[]; error: string | null; hasTaskFile: boolean } {
    ensureWatch(projectPath);
    const parentPath = resolveParent(projectPath);
    const taskSource = taskFileForWorkspace(projectPath, fs.existsSync, parentPath);
    try {
      const tasks = loadTasks(projectPath, { parentPath });
      return {
        tasks: tasks.map(task => ({
          ...task,
          taskSource,
          env: undefined,
          run: serializeRun(runs.get(taskKey(projectPath, task.label))),
        })),
        error: null,
        hasTaskFile: !!taskSource,
      };
    } catch (error) {
      return { tasks: [], error: messageOf(error), hasTaskFile: !!taskSource };
    }
  }

  function listTasksForProjects(projectPaths: string[]): Record<string, ReturnType<typeof listTasks>> {
    return Object.fromEntries(projectPaths.map(projectPath => [projectPath, listTasks(projectPath)]));
  }

  /** Every running task that owns a process (a compound only orchestrates its children). */
  function listProcesses(): Array<{
    projectPath: string;
    label: string;
    pid: number;
    startedAt: number | null;
    stopRequested: boolean;
  }> {
    const out = [];
    for (const run of runs.values()) {
      if (run.state !== 'running' || run.virtual || !run.process?.pid) continue;
      out.push({
        projectPath: run.projectPath,
        label: run.label,
        pid: run.process.pid,
        startedAt: run.startedAt || null,
        stopRequested: !!run.stopRequested,
      });
    }
    return out;
  }

  function shutdown(): void {
    for (const run of runs.values()) {
      if (run.state === 'running' && run.process) {
        try { run.process.kill(); } catch {}
      }
    }
    for (const projectWatchers of watchers.values()) {
      for (const watcher of projectWatchers) watcher.close();
    }
    watchers.clear();
  }

  return {
    getRun,
    listTasks,
    listTasksForProjects,
    listProcesses,
    resize,
    restartTask,
    sendInput,
    shutdown,
    startTask,
    stopAllTasks,
    stopTask,
  };
}

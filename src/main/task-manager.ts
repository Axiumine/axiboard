// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// node-pty is native: the bundle leaves it outside, and requires it as this module loads.
import * as pty from 'node-pty';
import { loadProjectTasks } from './task-config';
import type { LoadProjectTasksOptions, NormalizedTask } from './task-config';
import type { ShellProfile } from './shell-profiles';
import { createRunEnds, createRunStore, taskKey } from './task-runs';
import type { Run, SerializedRun, TaskLogger, TaskProcess, TaskPty } from './task-runs';
import { createSpawner } from './task-spawn';
import { createLauncher } from './task-launch';
import { createControls } from './task-controls';
import { createListing } from './task-listing';

export { taskKey };
export type { SerializedRun, TaskLogger, TaskProcess, TaskPty };

export interface TaskManagerOptions {
  pty?: TaskPty;
  loadProjectTasks?: (projectPath: string, options?: LoadProjectTasksOptions) => NormalizedTask[];
  baseEnv?: NodeJS.ProcessEnv;
  log?: TaskLogger;
  send?: (channel: string, ...args: unknown[]) => void;
  getShellProfile: (projectPath: string) => Pick<ShellProfile, 'path' | 'args'>;
  resolveWorktreeParent?: (projectPath: string) => string | null | undefined;
  envFiles?: (projectPath: string) => string[];
  /** SIGKILLs a process and all it started, for a task that does not stop (task-controls.ts). */
  killTree?: ((rootPid: number) => Promise<unknown>) | undefined;
}

interface RunningProcess {
  projectPath: string;
  label: string;
  pid: number;
  startedAt: number | null;
  stopRequested: boolean;
}

/** Every running task that owns a process (a compound only orchestrates its children). */
function processesOf(runs: Map<string, Run>): RunningProcess[] {
  const out: RunningProcess[] = [];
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

function killAll(runs: Map<string, Run>): void {
  for (const run of runs.values()) {
    if (run.state === 'running' && run.process) {
      try {
        run.process.kill();
      } catch {
        /* It ended already. */
      }
    }
  }
}

/** What the options leave out. */
function withDefaults(options: TaskManagerOptions) {
  return {
    spawnPty: options.pty || pty,
    loadTasks: options.loadProjectTasks || loadProjectTasks,
    baseEnv: options.baseEnv || process.env,
    logger: options.log || console,
    send: options.send || (() => {}),
    // Project worktrees live under <project>/repos/<name>, which the path-shape
    // inference in task-config cannot see; the caller looks their parent up.
    resolveParent: options.resolveWorktreeParent || (() => null),
    getShellProfile: (projectPath: string) => options.getShellProfile(projectPath),
    envFiles: options.envFiles,
  };
}

export function createTaskManager(options: TaskManagerOptions) {
  const sources = withDefaults(options);
  const store = createRunStore(sources.send);
  const ends = createRunEnds(store);
  const spawnLeaf = createSpawner(sources, store, ends);
  const startTask = createLauncher({ ...sources, spawnLeaf }, store, ends);
  const { stopTask, restartTask, stopAllTasks, sendInput, resize } = createControls({ logger: sources.logger, startTask, killTree: options.killTree }, store, ends);
  const { listTasks, listTasksForProjects, closeWatches } = createListing(sources, store);

  const getRun = (projectPath: string, label: string): SerializedRun | null => store.serializeRun(store.runs.get(taskKey(projectPath, label)), true);
  const listProcesses = (): RunningProcess[] => processesOf(store.runs);

  function shutdown(): void {
    killAll(store.runs);
    closeWatches();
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

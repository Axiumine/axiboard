// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stopping, restarting and typing into the runs of tasks, for task-manager.ts.

import { messageOf, taskKey } from './task-runs';
import type { Run, RunEnds, RunStore, SerializedRun, TaskLogger, TaskProcess } from './task-runs';

export interface TaskControlling {
  logger: TaskLogger;
  startTask: (projectPath: string, label: string) => SerializedRun | null;
  /** SIGKILLs a process and all it started (process-monitor.ts). */
  killTree?: ((rootPid: number) => Promise<unknown>) | undefined;
}

/** How long a process has to end after a stop before that is said of it. */
const STUBBORN_MS = 5000;

const STUBBORN = '\r\n[The task did not stop. Stop it again to kill it and all it started.]\r\n';

/** All it started first, while their parent still tells them apart from the rest, then the process itself. */
async function killForGood(child: TaskProcess, killTree: TaskControlling['killTree'], failed: (error: unknown) => void): Promise<void> {
  try {
    if (child.pid) await killTree?.(child.pid);
  } catch (error) {
    failed(error);
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Windows takes no signal: its plain kill ends the console's processes.
    child.kill();
  }
}

/** What a stop asks of a process, and what is done about one that goes on all the same. */
function createKiller({ logger, killTree }: TaskControlling, { appendOutput, emitState }: RunStore) {
  /** Told to stop and still there, as told to the user: the next stop kills. */
  const stubborn = new WeakSet<TaskProcess>();
  const watched = new WeakSet<TaskProcess>();
  const failed = (target: Run, error: unknown): void => logger.warn(`[task] stop ${target.label}: ${messageOf(error)}`);

  function watch(target: Run, child: TaskProcess): void {
    if (watched.has(child)) return;
    watched.add(child);
    const timer = setTimeout(() => {
      // It ended, and perhaps started again with another process.
      if (target.state !== 'running' || target.process !== child) return;
      stubborn.add(child);
      appendOutput(target, STUBBORN);
      emitState(target);
    }, STUBBORN_MS);
    timer.unref();
  }

  function kill(target: Run): void {
    target.stopRequested = true;
    const child = target.process;
    if (!child) return;
    if (stubborn.has(child)) {
      const lost = (error: unknown): void => failed(target, error);
      void killForGood(child, killTree, lost).catch(lost);
      return;
    }
    try {
      child.kill();
    } catch (error) {
      failed(target, error);
    }
    watch(target, child);
  }

  return { kill, isStubborn: (run: Run): boolean => !!run.process && stubborn.has(run.process) };
}

/** Stopping the processes of a run. */
function createStopper(kill: (target: Run) => void, { runs, emitState, targetsOf }: RunStore, { syncCompound }: RunEnds) {
  /** What no exit of a process will say: the run is over, or waits for nothing more. */
  function settle(run: Run, targets: (Run | undefined)[]): void {
    if (!run.virtual && !run.process) {
      run.state = 'stopped';
      run.endedAt = Date.now();
    }
    if (run.virtual && !targets.some((target) => target?.state === 'running')) {
      run.orchestrationPending = false;
      syncCompound(run);
    }
  }

  return function stopTask(projectPath: string, label: string): { ok: boolean; error?: string } {
    const run = runs.get(taskKey(projectPath, label));
    if (!run || run.state !== 'running') return { ok: false, error: 'Task is not running' };
    run.stopRequested = true;
    const targets = targetsOf(run);
    for (const target of targets) {
      if (target?.state === 'running') kill(target);
    }
    settle(run, targets);
    emitState(run);
    return { ok: true };
  };
}

export function createControls(controlling: TaskControlling, store: RunStore, ends: RunEnds) {
  const { startTask } = controlling;
  const { runs, targetsOf } = store;
  const { kill, isStubborn } = createKiller(controlling, store);
  const stopTask = createStopper(kill, store, ends);

  function restartTask(projectPath: string, label: string): SerializedRun | null | { ok: true; restarting: true } {
    const run = runs.get(taskKey(projectPath, label));
    if (run?.state === 'running') {
      stopTask(projectPath, label);
      const waitForExit = run.virtual ? Promise.all([...run.children].map((key) => runs.get(key)?.exitPromise).filter((exit): exit is Promise<Run> => !!exit)) : run.exitPromise;
      void Promise.resolve(waitForExit).finally(() => startTask(projectPath, label));
      return { ok: true, restarting: true };
    }
    return startTask(projectPath, label);
  }

  function stopAllTasks(projectPath: string): { ok: true; stopped: number } {
    const activeRuns = [...runs.values()].filter((run) => run.projectPath === projectPath && run.state === 'running').sort((a, b) => Number(b.virtual) - Number(a.virtual));
    for (const run of activeRuns) {
      // Stopping a compound marks its children too: do not kill the same process again below. One that did not stop is
      // asked again, which kills it.
      if ((!run.stopRequested || isStubborn(run)) && run.state === 'running') stopTask(projectPath, run.label);
    }
    return { ok: true, stopped: activeRuns.length };
  }

  function sendInput(projectPath: string, label: string, data: string): void {
    for (const target of targetsOf(runs.get(taskKey(projectPath, label)))) {
      if (target?.state === 'running') target.process?.write(data);
    }
  }

  function resize(projectPath: string, label: string, cols: number, rows: number): void {
    for (const target of targetsOf(runs.get(taskKey(projectPath, label)))) {
      if (target?.state !== 'running') continue;
      try {
        target.process?.resize(Math.max(2, cols), Math.max(1, rows));
      } catch {
        /* It ended meanwhile. */
      }
    }
  }

  return { stopTask, restartTask, stopAllTasks, sendInput, resize };
}

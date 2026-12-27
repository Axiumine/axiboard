// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stopping, restarting and typing into the runs of tasks, for task-manager.ts.

import { messageOf, taskKey } from './task-runs';
import type { Run, RunEnds, RunStore, SerializedRun, TaskLogger } from './task-runs';

export interface TaskControlling {
  logger: TaskLogger;
  startTask: (projectPath: string, label: string) => SerializedRun | null;
}

/** Stopping the processes of a run. */
function createStopper(logger: TaskLogger, { runs, emitState, targetsOf }: RunStore, { syncCompound }: RunEnds) {
  function kill(target: Run): void {
    target.stopRequested = true;
    try {
      target.process?.kill();
    } catch (error) {
      logger.warn(`[task] stop ${target.label}: ${messageOf(error)}`);
    }
  }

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

export function createControls({ logger, startTask }: TaskControlling, store: RunStore, ends: RunEnds) {
  const { runs, targetsOf } = store;
  const stopTask = createStopper(logger, store, ends);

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
      // Stopping a compound marks its children too: do not kill the same process again below.
      if (!run.stopRequested && run.state === 'running') stopTask(projectPath, run.label);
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

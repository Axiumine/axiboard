// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting a task with what it depends on, for task-manager.ts.

import { resolveTaskGraph } from './task-config';
import type { LoadProjectTasksOptions, NormalizedTask, TaskGraphNode } from './task-config';
import { messageOf, taskKey } from './task-runs';
import type { Run, RunEnds, RunStore, SerializedRun } from './task-runs';

export interface TaskLaunching {
  loadTasks: (projectPath: string, options?: LoadProjectTasksOptions) => NormalizedTask[];
  resolveParent: (projectPath: string) => string | null | undefined;
  spawnLeaf: (run: Run, task: NormalizedTask) => Run;
}

/** Starts the processes of a graph of tasks under the run of its root. */
function createGraphRunner({ createRun, appendOutput, emitState }: RunStore, { syncCompound }: RunEnds, spawnLeaf: TaskLaunching['spawnLeaf']) {
  /** A task that runs a process, as part of `rootRun`'s graph or as its root. */
  function launchLeaf(task: NormalizedTask, rootRun: Run, isRoot: boolean): Run {
    if (isRoot) return spawnLeaf(rootRun, task);
    const run = createRun(rootRun.projectPath, task);
    run.subscribers.add(rootRun.key);
    rootRun.children.add(run.key);
    if (run.state === 'running' && run.outputBuffer.length) {
      appendOutput(rootRun, run.outputBuffer.join(''));
    }
    return spawnLeaf(run, task);
  }

  async function launchInSequence(dependencies: TaskGraphNode[], rootRun: Run): Promise<void> {
    for (const dependency of dependencies) {
      if (rootRun.stopRequested) break;
      const child = await launchNode(dependency, rootRun);
      if (!dependency.task.isBackground && child.exitPromise) await child.exitPromise;
    }
  }

  async function launchNode(node: TaskGraphNode, rootRun: Run, isRoot = false): Promise<Run> {
    if (rootRun.stopRequested) return rootRun;
    const { task, dependencies } = node;
    if (task.type !== 'compound') return launchLeaf(task, rootRun, isRoot);

    if (task.dependsOrder === 'sequence') await launchInSequence(dependencies, rootRun);
    else await Promise.all(dependencies.map((dependency) => launchNode(dependency, rootRun)));
    return rootRun;
  }

  return function orchestrate(graph: TaskGraphNode, rootRun: Run): void {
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
  };
}

export function createLauncher({ loadTasks, resolveParent, spawnLeaf }: TaskLaunching, store: RunStore, ends: RunEnds) {
  const { runs, serializeRun, appendOutput, createRun, resetRun } = store;
  const { finishRun } = ends;
  const orchestrate = createGraphRunner(store, ends, spawnLeaf);

  // Configuration and dependency errors happen before spawning. Retain them
  // just like process output so View log works after the menu is reopened.
  function failedToStart(projectPath: string, task: Pick<NormalizedTask, 'label' | 'type'>, error: unknown): SerializedRun | null {
    const run = createRun(projectPath, task);
    resetRun(run, { virtual: task.type === 'compound' });
    run.orchestrationPending = false;
    run.error = messageOf(error);
    appendOutput(run, `\r\nTask failed to start: ${run.error}\r\n`);
    finishRun(run, null, null);
    return serializeRun(run, true);
  }

  return function startTask(projectPath: string, label: string): SerializedRun | null {
    const existing = runs.get(taskKey(projectPath, label));
    if (existing?.state === 'running') return serializeRun(existing, true);
    let tasks: NormalizedTask[] | undefined;
    try {
      // Use the same source lookup as the menu, including inherited worktree tasks.
      tasks = loadTasks(projectPath, { parentPath: resolveParent(projectPath) ?? null });
      const graph = resolveTaskGraph(tasks, label);

      const rootRun = createRun(projectPath, graph.task);
      resetRun(rootRun, { virtual: graph.task.type === 'compound' });
      orchestrate(graph, rootRun);
      return serializeRun(rootRun, true);
    } catch (error) {
      return failedToStart(projectPath, tasks?.find((candidate) => candidate.label === label) || { label, type: 'shell' }, error);
    }
  };
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting the process of a task in the login shell, for task-manager.ts.

import fs from 'fs';

import type { NormalizedTask } from './task-config';
import { envSourcePrefix, isWslShell, quoteArgForShell, quoteArgvForShell, shellArgs, windowsToWslPath } from './shell-profiles';
import type { ShellProfile } from './shell-profiles';
import { messageOf } from './task-runs';
import type { Run, RunEnds, RunStore, TaskLogger, TaskPty } from './task-runs';

export interface TaskSpawning {
  spawnPty: TaskPty;
  baseEnv: NodeJS.ProcessEnv;
  logger: TaskLogger;
  getShellProfile: (projectPath: string) => Pick<ShellProfile, 'path' | 'args'>;
  envFiles: ((projectPath: string) => string[]) | undefined;
}

function effectiveEnv(task: NormalizedTask, baseEnv: NodeJS.ProcessEnv): Record<string, string> {
  // A task file may set a number: every value reaches the process as text.
  const env: Record<string, string | number | boolean | null | undefined> = {
    ...baseEnv,
    TERM: baseEnv.TERM || 'xterm-256color',
    COLORTERM: baseEnv.COLORTERM || 'truecolor',
    FORCE_COLOR: baseEnv.FORCE_COLOR || '1',
    ...task.env,
  };
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === null) continue;
    if (value !== undefined) result[name] = String(value);
  }
  return result;
}

/** The task's command as its shell reads it. */
function commandLine(task: NormalizedTask, shell: string): string {
  const executable = task.executable ?? '';
  const taskArgs = task.args ?? [];
  const quoted = taskArgs.length ? ` ${quoteArgvForShell(shell, taskArgs)}` : '';
  const program = task.type === 'shell' ? executable : quoteArgForShell(shell, executable);
  return `${program}${quoted}`;
}

function spawnSpec(task: NormalizedTask, projectPath: string, { getShellProfile, envFiles }: TaskSpawning): { executable: string; args: string[]; cwd: string } {
  if (!fs.existsSync(task.cwd)) throw new Error(`Task working directory does not exist: ${task.cwd}`);

  // Always the selected login shell: packaged desktop apps inherit a minimal
  // environment, and the shell restores the user's PATH. Process-task
  // executables and arguments are quoted one by one below, so they do not
  // gain shell-expression semantics.
  const profile = getShellProfile(projectPath);
  const shell = profile.path;
  const extraArgs = [...(profile.args || [])];
  let cwd = task.cwd;
  if (isWslShell(shell)) {
    extraArgs.unshift('--cd', windowsToWslPath(cwd));
    // wsl.exe itself needs a Windows cwd.
    cwd = projectPath;
  }
  const command = envSourcePrefix(shell, envFiles?.(projectPath)) + commandLine(task, shell);
  return { executable: shell, args: shellArgs(shell, command, extraArgs), cwd };
}

/** Returns `spawnLeaf(run, task)`: the run gets a process, unless it has one. */
export function createSpawner(spawning: TaskSpawning, { resetRun, appendOutput }: RunStore, { finishRun }: RunEnds) {
  const { spawnPty, baseEnv, logger } = spawning;

  return function spawnLeaf(run: Run, task: NormalizedTask): Run {
    if (run.state === 'running' && run.process) return run;
    resetRun(run);
    try {
      const spec = spawnSpec(task, run.projectPath, spawning);
      logger.info(`[task] ${task.label}: ${spec.executable} ${spec.args.join(' ')}`);
      run.process = spawnPty.spawn(spec.executable, spec.args, {
        name: 'xterm-256color',
        cols: 120,
        rows: 30,
        cwd: spec.cwd,
        env: effectiveEnv(task, baseEnv),
      });
    } catch (error) {
      run.error = messageOf(error);
      appendOutput(run, `\r\nTask failed to start: ${run.error}\r\n`);
      finishRun(run, null, null);
      throw error;
    }
    run.exitPromise = new Promise<Run>((resolve) => {
      run.resolveExit = resolve;
    });
    run.process.onData((data) => {
      appendOutput(run, data);
    });
    run.process.onExit(({ exitCode, signal }) => {
      finishRun(run, exitCode, signal);
    });
    return run;
  };
}

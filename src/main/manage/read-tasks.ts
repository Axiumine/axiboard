// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_tasks: the tasks of a project's folders and, for one of them, the last
// lines of its log, at once or once something happens. Never the whole log.

import { stripVTControlCharacters } from 'node:util';
import { fieldsOf } from '../../common/unknown-values';
import type { Caller } from '../session-control-read';
import type { ManageSources } from './manage-types';
import type { TaskFolders, TaskPlace } from './task-folders';

export interface ReadTasksDeps {
  app: Pick<ManageSources, 'ask'>;
  taskFolders: TaskFolders;
  refuse: (message: string) => never;
  /** How often a wait looks again. */
  pollMs?: number;
}

export interface ReadTasksArgs extends TaskPlace {
  lines: number;
  waitSeconds: number;
  untilText?: string;
}

interface Log {
  state: string;
  exitCode?: number;
  output: string;
}

const POLL_MS = 500;
const MAX_CHARS = 30_000;
// What is left of the control characters once the terminal's sequences are gone.
const CONTROLS = /[^\P{Cc}\n\t]/gu;

/** A log as a terminal shows it: without its sequences, and of a line written over, the last. */
function plainLog(raw: string): string {
  return raw
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => stripVTControlCharacters(line.split('\r').findLast(Boolean) ?? '').replace(CONTROLS, ''))
    .join('\n');
}

const lastLines = (output: string, lines: number): string => output.trimEnd().split('\n').slice(-lines).join('\n').slice(-MAX_CHARS);

const pause = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

export function createReadTasks({ app, taskFolders, refuse, pollMs = POLL_MS }: ReadTasksDeps) {
  async function logOf(folder: string, label: string): Promise<Log> {
    const run = fieldsOf(await app.ask('get-task-run', folder, label));
    if (typeof run.state !== 'string') return { state: 'not started', output: '' };
    const exitCode = typeof run.exitCode === 'number' ? { exitCode: run.exitCode } : {};
    return { state: run.state, ...exitCode, output: plainLog(typeof run.output === 'string' ? run.output : '') };
  }

  /** Looks now, then again until the text is there, the task no longer runs or the time is up. */
  async function waited(folder: string, label: string, { waitSeconds, untilText }: ReadTasksArgs, signal?: AbortSignal) {
    const until = Date.now() + waitSeconds * 1000;
    for (;;) {
      const log = await logOf(folder, label);
      const found = untilText === undefined ? undefined : log.output.includes(untilText);
      const over = found === true || log.state !== 'running' || Date.now() >= until;
      if (over || signal?.aborted) return { ...log, ...(found === undefined ? {} : { found }) };
      await pause(Math.min(pollMs, until - Date.now()), signal);
    }
  }

  /** Every task of the folders, with what it does now; never its command. */
  async function overview(caller: Caller, args: ReadTasksArgs) {
    const { project, folders } = taskFolders.within(caller, args);
    const tasks: { folder: string; label: string; type: string; state: string }[] = [];
    const problems: { folder: string; problem: string }[] = [];
    for (const folder of folders) {
      const listed = await taskFolders.list(folder);
      if (listed.error) problems.push({ folder, problem: listed.error });
      tasks.push(...listed.tasks.map(({ label, type, run }) => ({ folder, label, type, state: run?.state ?? 'not started' })));
    }
    return { project: project.name, tasks, ...(problems.length ? { problems } : {}) };
  }

  return async (caller: Caller, args: ReadTasksArgs, signal?: AbortSignal) => {
    const { label, untilText, waitSeconds } = args;
    if (label === undefined) {
      if (waitSeconds || untilText !== undefined) refuse('"waitSeconds" and "untilText" need "label".');
      return overview(caller, args);
    }
    const { project, folder } = await taskFolders.folderOf(caller, args, label);
    const { output, ...log } = await waited(folder, label, args, signal);
    return { project: project.name, folder, label, ...log, output: lastLines(output, args.lines) };
  };
}

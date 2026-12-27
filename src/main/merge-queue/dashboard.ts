// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program's own dashboard, run in a terminal for the Queue tab: read only, one process for each tab that shows it,
// ended when the tab goes away and when the app quits.

import { randomUUID } from 'node:crypto';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { TaskProcess, TaskPty } from '../task-manager';
import { programEnv } from './git-mq-program';

export interface DashboardDeps {
  /** Where the program is. */
  program: () => string | null;
  emit: (channel: string, ...args: unknown[]) => void;
  /** node-pty; the tests give their own. */
  pty?: TaskPty;
  env?: NodeJS.ProcessEnv;
}

export interface Dashboards {
  open(root: string, size: unknown): { id: string } | { error: string };
  input(id: unknown, data: unknown): void;
  resize(id: unknown, size: unknown): void;
  close(id: unknown): void;
  closeAll(): void;
}

const MAX_OPEN = 8;
const NO_COLOURS = new Set(['NO_COLOR', 'FORCE_COLOR', 'CLICOLOR']);

const within = (value: unknown, min: number, max: number, otherwise: number): number => (typeof value === 'number' && Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : otherwise);

function sizeOf(value: unknown): { cols: number; rows: number } {
  const { cols, rows } = fieldsOf(value);
  return { cols: within(cols, 20, 500, 80), rows: within(rows, 5, 200, 24) };
}

/** The program's environment, with its colours back and nothing that can be done from the dashboard. */
function dashboardEnv(source: NodeJS.ProcessEnv): Record<string, string> {
  const env = { ...programEnv(source), TERM: 'xterm-256color', GIT_MQ_UI_READ_ONLY: '1' };
  return Object.fromEntries(Object.entries(env).filter(([name]) => !NO_COLOURS.has(name)));
}

function start(deps: DashboardDeps, program: string, root: string, size: unknown): TaskProcess {
  // node-pty is native and stays external to the bundle; it is loaded when a dashboard is first opened.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: the app starts without loading it for this
  const pty = deps.pty ?? (require('node-pty') as TaskPty);
  return pty.spawn(program, ['ui'], { name: 'xterm-256color', ...sizeOf(size), cwd: root, env: dashboardEnv(deps.env ?? process.env) });
}

function end(child: TaskProcess): void {
  try {
    child.kill();
  } catch {
    /* gone already */
  }
}

export function createDashboards(deps: DashboardDeps): Dashboards {
  const running = new Map<string, TaskProcess>();
  const find = (id: unknown): TaskProcess | undefined => running.get(String(id));

  function follow(id: string, child: TaskProcess): void {
    running.set(id, child);
    child.onData((data) => {
      if (running.has(id)) deps.emit('merge-queue-dashboard-data', id, data);
    });
    child.onExit(() => {
      if (running.delete(id)) deps.emit('merge-queue-dashboard-exit', id);
    });
  }

  return {
    open(root, size) {
      const program = deps.program();
      if (!program) return { error: 'The program the merge queue needs is not installed.' };
      if (running.size >= MAX_OPEN) return { error: 'Too many dashboards are open. Close one first.' };
      try {
        const child = start(deps, program, root, size);
        const id = randomUUID();
        follow(id, child);
        return { id };
      } catch (err) {
        return { error: `The dashboard could not start: ${messageOf(err)}` };
      }
    },
    input(id, data) {
      if (typeof data === 'string') find(id)?.write(data);
    },
    resize(id, size) {
      const { cols, rows } = sizeOf(size);
      find(id)?.resize(cols, rows);
    },
    close(id) {
      const child = find(id);
      if (child && running.delete(String(id))) end(child);
    },
    closeAll() {
      const children = [...running.values()];
      running.clear();
      children.forEach(end);
    },
  };
}

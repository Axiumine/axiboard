// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A call of a global of the task runner on its page (task-runner.scenarios.js): an interaction, then settle.
import { invoke, must } from '../../must.ts';
import type { Env } from '../types';
import type { TaskProject } from './types';

export { invoke, must };

/** The caller of one page's globals: what a call gives depends on the name of the global. */
export function caller(env: Env) {
  function call(name: 'createProjectTaskButton', ...args: unknown[]): Promise<HTMLElement>;
  function call(name: 'findProject', ...args: unknown[]): Promise<TaskProject | null>;
  function call(name: 'runningTaskCount', ...args: unknown[]): Promise<number>;
  function call(name: string, ...args: unknown[]): Promise<unknown>;
  async function call(name: string, ...args: unknown[]): Promise<unknown> {
    let out: unknown;
    await env.run((w) => {
      out = invoke(w, name, ...args);
    });
    out = await out;
    await env.settle();
    return out;
  }
  return call;
}

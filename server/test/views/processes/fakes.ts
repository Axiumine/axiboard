// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up engine and made-up dialogs for the actions of the views.
import type { Owner, OwnedProcess, ProcessUsage } from '@axiboard/shared/process-usage';
import type { ActionDeps } from '../../../src/views/processes/deps';
import type { Mark } from '../../../src/views/processes/marks';

export interface Fake extends ActionDeps {
  readonly calls: unknown[][];
  readonly asked: { title: string; text: string; yes?: string; danger?: boolean }[];
  readonly notices: string[];
}

/** `answers` by method: a value, or a function that may throw. `yes` answers every question. */
export function fake(answers: Record<string, unknown> = {}, yes = true): Fake {
  const calls: unknown[][] = [];
  const asked: Fake['asked'] = [];
  const notices: string[] = [];
  const request = async (method: string, ...params: unknown[]): Promise<unknown> => {
    calls.push([method, ...params]);
    const answer = answers[method];
    return typeof answer === 'function' ? (answer as (...args: unknown[]) => unknown)(...params) : answer;
  };
  return {
    calls,
    asked,
    notices,
    link: { request: request as unknown as ActionDeps['link']['request'] },
    dialogs: {
      confirm: async (question) => {
        asked.push(question);
        return yes;
      },
      notice: (text, kind) => {
        notices.push(`${kind ?? 'info'}: ${text}`);
      },
    },
  };
}

export function marks(): { mark: Mark; said: string[] } {
  const said: string[] = [];
  return { said, mark: (name, keys, on) => said.push(`${name} ${keys.join(',')} ${String(on)}`) };
}

export const fails = (message: string) => (): never => {
  throw new Error(message);
};

export const owner = (patch: Partial<Owner> = {}): Owner => ({ kind: 'session', id: 's1', pid: 100, type: 'cli', runtime: 'claude', projectPath: '/code/acme/app', startedAt: null, stopRequested: false, rssBytes: 1024 ** 3, cpu: 2, processCount: 2, processes: [], found: true, ...patch });

export const proc = (patch: Partial<OwnedProcess> = {}): OwnedProcess => ({ pid: 101, ppid: 100, rssBytes: 1024 ** 2, cpu: 1, name: 'node', depth: 1, command: 'node cli.js', label: 'node cli.js', ...patch });

export const usage = (patch: Partial<ProcessUsage> = {}): ProcessUsage => ({ platform: 'linux', totalMemBytes: 16 * 1024 ** 3, usedMemBytes: 8 * 1024 ** 3, app: { rssBytes: 1024 ** 3, cpu: 1, processCount: 3 }, owners: [], sampledAt: Date.parse('2026-11-13T12:00:00Z'), ...patch });

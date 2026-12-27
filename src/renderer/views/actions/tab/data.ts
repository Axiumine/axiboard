// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tab reads main with and keeps the answers in: the call by name, the
// empty entry, and the lookups in a repository's data.
import type { Entry, Rate, RepoData, Workflow } from './types';
import { reasonOf } from '../../../../common/unknown-values';
import { askMain } from '../api-call';

/** What window.api answers with, as far as the tab reads it. */
export interface Answer {
  ok?: boolean;
  error?: string;
  code?: string;
  remotes?: { name: string; slug: string }[];
  rate?: Rate;
  workflows?: Workflow[];
  lockfile?: boolean;
  repo?: RepoData['repo'];
  message?: string;
  runId?: number;
  branches?: string[];
  tags?: string[];
  [key: string]: unknown;
}

/** Call a preload method; a missing one or a throw comes back as { error }. */
export function actApi<T = object>(name: string, ...args: unknown[]): Promise<Answer & T>;
export function actApi(name: string, ...args: unknown[]): Promise<unknown> {
  return askMain(name, args, reasonOf);
}

export function actEntry<T>(): Entry<T> {
  return { data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0 };
}

export function actRunsKey(data: RepoData): string {
  return `${data.page.kind === 'runs' ? data.page.workflowId || '' : ''}|${data.query.trim()}|${data.pageNo}`;
}

export function actWorkflow(data: RepoData, id: number | string | null): Workflow | null {
  const list = data.workflows.data?.workflows || [];
  return list.find((w) => String(w.id) === String(id)) || null;
}

export function actRemoteOpts(data: RepoData, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return data.remote ? { remote: data.remote, ...extra } : { ...extra };
}

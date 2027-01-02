// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The texts the search of the pull requests looks through (descriptions, comments, paths of the changed files), read by
// the computer a few pull requests at a time and kept while the app runs: one is read again once GitHub has changed it.
import { useEffect } from 'react';
import { create } from 'zustand';

import { onComputerChange } from '@/store/connection';
import { ask } from '@/worktrees/queries';
import { prTextsStale, type PrTexts } from '@axiboard/shared/pulls-search';
import type { PullRequestTextsAnswer } from '@axiboard/shared/remote/dto-pulls';
import type { PullRequest } from './model';
import type { PullTarget } from './queries';

// As many as the computer reads in one request, and as many requests at once as the desktop makes.
const BATCH = 20;
const PARALLEL = 2;
// A pull request with many files takes some requests to GitHub.
const TIMEOUT_MS = 120_000;

/** What is known of a repository's texts; `failed` are not asked again until a retry. */
export type PullTexts = { map: ReadonlyMap<number, PrTexts>; failed: ReadonlySet<number>; pending: ReadonlySet<number>; running: number; error: string | null };

export const NO_TEXTS: PullTexts = { map: new Map(), failed: new Set(), pending: new Set(), running: 0, error: null };

/** By `textsKey`. Another computer's repositories are others, even at the same path: `epoch` tells their late answers. */
const useTexts = create<{ epoch: number; byRepo: Record<string, PullTexts> }>(() => ({ epoch: 0, byRepo: {} }));
onComputerChange(() => useTexts.setState(({ epoch }) => ({ epoch: epoch + 1, byRepo: {} })));

export const textsKey = (projectId: string, { folder, remote }: PullTarget): string => [projectId, folder, remote ?? ''].join('\n');

const textsAt = (key: string): PullTexts => useTexts.getState().byRepo[key] ?? NO_TEXTS;
const patch = (key: string, change: (texts: PullTexts) => Partial<PullTexts>) => useTexts.setState(({ byRepo }) => ({ byRepo: { ...byRepo, [key]: { ...(byRepo[key] ?? NO_TEXTS), ...change(byRepo[key] ?? NO_TEXTS) } } }));

const without = (set: ReadonlySet<number>, numbers: readonly number[]) => new Set([...set].filter((number) => !numbers.includes(number)));

/** The texts that came are kept; those GitHub did not give are noted as failed, with why. */
function noted({ map, failed, error }: PullTexts, numbers: readonly number[], answer: PullRequestTextsAnswer): Pick<PullTexts, 'map' | 'failed' | 'error'> {
  const came = answer.ok ? answer.items : [];
  const missing = numbers.filter((number) => !came.some((item) => item.number === number));
  const why = answer.ok ? 'GitHub did not give them.' : answer.error || 'GitHub could not be read.';
  return { map: new Map([...map, ...came.map((item) => [item.number, item] as const)]), failed: new Set([...failed, ...missing]), error: missing.length ? why : error };
}

async function read(projectId: string, target: PullTarget, numbers: number[]): Promise<void> {
  const key = textsKey(projectId, target);
  const { epoch } = useTexts.getState();
  patch(key, (texts) => ({ running: texts.running + 1, pending: new Set([...texts.pending, ...numbers]) }));
  const answer = await ask<PullRequestTextsAnswer>('get-pull-request-texts', [projectId, target.folder, { ...(target.remote ? { remote: target.remote } : {}), numbers }], TIMEOUT_MS);
  if (useTexts.getState().epoch !== epoch) return;
  patch(key, (texts) => ({ ...noted(texts, numbers, answer), running: texts.running - 1, pending: without(texts.pending, numbers) }));
}

/** Asks for the texts of `candidates` that were never read, or that GitHub has changed since. Each answer makes room for the next. */
function readMissing(projectId: string, target: PullTarget, candidates: readonly PullRequest[]): void {
  const { map, failed, pending, running } = textsAt(textsKey(projectId, target));
  const need = candidates.filter((pr) => !pending.has(pr.number) && !failed.has(pr.number) && prTextsStale(map.get(pr.number), pr)).map((pr) => pr.number);
  for (let free = PARALLEL - running; free > 0 && need.length; free--) void read(projectId, target, need.splice(0, BATCH));
}

/** What a search looks through in one repository. */
export type Candidates = PullTarget & { candidates: readonly PullRequest[] };

/** The texts read so far, by `textsKey`; while `searching`, those still missing for what is looked through are read. */
export function useSearchTexts(projectId: string, repos: readonly Candidates[], searching: boolean): Record<string, PullTexts> {
  const byRepo = useTexts((s) => s.byRepo);
  useEffect(() => {
    if (searching) for (const { candidates, ...target } of repos) readMissing(projectId, target, candidates);
  }, [projectId, repos, searching, byRepo]);
  return byRepo;
}

/** The pull requests GitHub did not give the texts of are asked for again. */
export function retryTexts(projectId: string, targets: readonly PullTarget[]): void {
  for (const target of targets) patch(textsKey(projectId, target), () => ({ failed: new Set(), error: null }));
}

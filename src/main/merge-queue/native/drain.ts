// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One drain: what a dead one left is taken back, then a batch is taken from the queue and verified, again from the
// tip of the target when that moved meanwhile. One at a time in a repository, whatever process it is in.

import { QueueError } from '../engine';
import type { DrainRequest, DrainResult } from '../engine';
import { bisect } from './bisect';
import type { CheckPrograms } from './check-run';
import { findConfig, parseConfig } from './config';
import type { NativeConfig } from './config';
import { drainLock } from './actions';
import { tryLock } from './lock';
import { selectBatch, tidy } from './plan';
import { drop, fetchTarget, ok, originRef, PUSHING_REF, say } from './repo';
import type { Repo } from './repo';
import { makeScratch, removeScratch } from './scratch';
import { readState, updateState } from './store';
import type { Emit, State, StoredEntry } from './store';
import { markLanded, throwIfStopped } from './verify';
import type { Run } from './verify';

const DRAIN_MS = 2 * 60 * 60_000;
/** How many times a batch is verified again because the target moved. */
const ATTEMPTS = 4;

/** The entries in verification go back to the queue. */
function release(state: State): void {
  for (const entry of state.entries) if (entry.state === 'verifying') entry.state = 'queued';
  state.batch = null;
}

/** What a drain that died had pushed is read from origin: what is there has landed. */
async function recover(repo: Repo): Promise<void> {
  const { pushing, batches } = readState(repo.dir);
  let there = false;
  if (pushing) {
    const { target } = await findConfig(repo);
    if (!(await fetchTarget(repo, target))) throw new QueueError('failed', 'origin could not be reached.');
    there = await ok(repo.git, repo.root, ['merge-base', '--is-ancestor', pushing.commit, originRef(target)]);
  }
  const refs = await updateState(repo.dir, (state, emit) => {
    const landed = pushing && there ? markLanded(state, emit, pushing.entries, { commit: pushing.commit, batch: batches, seconds: null }) : [];
    state.pushing = null;
    release(state);
    return landed;
  });
  await drop(repo, [...refs, PUSHING_REF]);
  await removeScratch(repo);
}

interface Taken {
  paused: boolean;
  batch: number;
  entries: StoredEntry[];
  refs: string[];
  rejected: string[];
}

/** Takes the next batch and marks it in verification. */
function take(state: State, emit: Emit, config: NativeConfig, base: string): Taken {
  if (state.paused) return { paused: true, batch: state.batches, entries: [], refs: [], rejected: [] };
  const { refs, rejected } = tidy(state, emit);
  const size = config.adaptive ? Math.max(1, config.batchSize >> Math.min(state.failures, 16)) : config.batchSize;
  const ids = selectBatch(state.entries, size);
  if (!ids.length) return { paused: false, batch: state.batches, entries: [], refs, rejected };
  state.batches += 1;
  const entries = ids.flatMap((id) => state.entries.filter((entry) => entry.id === id));
  for (const entry of entries) entry.state = 'verifying';
  state.batch = {
    number: state.batches,
    entries: ids,
    baseCommit: base,
    startedAt: Date.now(),
    currentGate: null,
    gates: config.gates.map((gate) => ({ name: gate.name, status: 'pending', elapsedSeconds: 0 })),
    bisection: { entries: ids, outcome: 'testing', children: [] },
  };
  return { paused: false, batch: state.batches, entries, refs, rejected };
}

async function verifyBatch(run: Run, entries: StoredEntry[]): Promise<'held' | 'moved' | null> {
  const before = run.rejected.length;
  run.folder = await makeScratch(run.repo, run.base);
  const stop = await bisect(run, entries);
  await updateState(run.repo.dir, (state) => {
    release(state);
    if (run.rejected.length > before) state.failures += 1;
    else if (run.landed.length) state.failures = 0;
  });
  return stop;
}

interface Outcome {
  moved: boolean;
  result: Partial<DrainResult>;
}

/** One batch, on the tip the target has now. */
async function pass(run: Run): Promise<Outcome> {
  const { repo } = run;
  throwIfStopped(run);
  const { target } = await findConfig(repo);
  if (!(await fetchTarget(repo, target))) throw new QueueError('failed', 'origin could not be reached.');
  run.target = target;
  run.base = (await say(repo.git, repo.root, ['rev-parse', '--verify', originRef(target)])).trim();
  run.config = parseConfig((await findConfig(repo)).text);
  const taken = await updateState(repo.dir, (state, emit) => take(state, emit, run.config, run.base));
  await drop(repo, taken.refs);
  run.rejected.push(...taken.rejected);
  if (taken.paused) return { moved: false, result: { paused: true, batch: taken.batch } };
  if (!taken.entries.length) return { moved: false, result: { batch: taken.batch } };
  run.batch = taken.batch;
  run.startedAt = Date.now();
  const stop = await verifyBatch(run, taken.entries);
  return { moved: stop === 'moved', result: { batch: taken.batch, awaitingApproval: stop === 'held' } };
}

async function passes(run: Run): Promise<DrainResult> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const { moved, result } = await pass(run);
    if (moved) continue;
    const { landed, rejected, gateRuns, base } = run;
    return { batch: null, targetCommit: base, landed, rejected, gateRuns, paused: false, awaitingApproval: false, ...result };
  }
  // Busy: it is tried again later, and counts as no failure.
  throw new QueueError('busy', 'The target branch kept moving while it was verified. The queue tries again.');
}

/** A drain that ends early leaves nothing in verification and no worktree. */
async function cleanUp(repo: Repo): Promise<void> {
  if (readState(repo.dir).batch) await updateState(repo.dir, release);
  await removeScratch(repo);
}

export async function drain(repo: Repo, programs: CheckPrograms, { push, signal, timeoutMs }: DrainRequest = {}): Promise<DrainResult> {
  parseConfig((await findConfig(repo)).text);
  const held = tryLock(drainLock(repo));
  if (!held) throw new QueueError('busy', 'The repository is being verified already.');
  try {
    await recover(repo);
    const run: Run = {
      repo,
      programs,
      signal,
      deadline: Date.now() + (timeoutMs ?? DRAIN_MS),
      push: push === true,
      target: '',
      base: '',
      config: parseConfig((await findConfig(repo)).text),
      folder: '',
      batch: 0,
      startedAt: 0,
      gateRuns: 0,
      landed: [],
      rejected: [],
    };
    return await passes(run);
  } finally {
    try {
      await cleanUp(repo);
    } finally {
      held.release();
    }
  }
}

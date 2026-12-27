// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Verifying part of a batch: its commits on the tip of the target, then the checks, then the push with a lease on
// that tip. Before the push, what is pushed is written down, so that a drain that dies then is not repeated.

import fs from 'fs';
import path from 'path';
import { present } from '../../../common/present';
import { QueueError } from '../engine';
import type { RejectReason } from '../engine';
import { applyCommit } from './apply';
import { runCheck } from './check-run';
import type { CheckPrograms, CheckResult } from './check-run';
import { findConfig, parseConfig } from './config';
import type { Gate, NativeConfig } from './config';
import { drop, entryRef, fetchTarget, keep, ok, originRef, PUSHING_REF, say } from './repo';
import type { Repo } from './repo';
import { resetScratch } from './scratch';
import { updateState } from './store';
import type { Emit, State, StoredCard, StoredEntry } from './store';

const MAX_LOGS = 20;
/** How much of a check's output stays with its failure. */
const CARD_LOG_CHARS = 8 * 1024;

export interface Run {
  repo: Repo;
  programs: CheckPrograms;
  signal: AbortSignal | undefined;
  deadline: number;
  /** Push what waits for approval. */
  push: boolean;
  target: string;
  /** The tip of the target the batch is verified on: it advances with what lands. */
  base: string;
  config: NativeConfig;
  /** The drain's worktree. */
  folder: string;
  batch: number;
  startedAt: number;
  gateRuns: number;
  landed: string[];
  rejected: string[];
}

export type Failure = Pick<StoredCard, 'gate' | 'exitCode' | 'summary' | 'log' | 'logPath'> & { reason: RejectReason };

export type Verdict =
  | { kind: 'landed' }
  | { kind: 'failed'; failure: Failure }
  /** Verified and waiting for approval, or the target moved: the batch stops here. */
  | { kind: 'held' | 'moved' };

export function throwIfStopped({ signal, deadline }: Pick<Run, 'signal' | 'deadline'>): void {
  if (signal?.aborted) throw new QueueError('stopped', 'The merge queue operation was stopped.');
  if (Date.now() >= deadline) throw new QueueError('timeout', 'The merge queue did not finish in time.');
}

/** Keeps the output of a check that failed, the newest logs only. */
function writeLog({ repo, batch, gateRuns }: Run, log: string): string {
  const folder = path.join(repo.dir, 'logs');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${Date.now()}-${batch}-${gateRuns}.log`);
  fs.writeFileSync(file, log);
  for (const old of fs
    .readdirSync(folder)
    .sort((a, b) => a.localeCompare(b))
    .slice(0, -MAX_LOGS))
    fs.rmSync(path.join(folder, old), { force: true });
  return file;
}

async function showGate(run: Run, gate: Gate, status: string, elapsedSeconds: number): Promise<void> {
  await updateState(run.repo.dir, (state) => {
    // There is one while a drain verifies.
    const batch = present(state.batch, 'batch');
    batch.currentGate = status === 'running' ? gate.name : null;
    batch.gates = batch.gates.map((one) => (one.name === gate.name ? { name: one.name, status, elapsedSeconds } : one));
  });
}

function failed(run: Run, gate: Gate, result: CheckResult): Failure {
  const how = result.timedOut ? `timed out after ${Math.round(gate.timeoutMs / 1000)}s` : `failed with exit code ${result.code ?? 'none'}`;
  return {
    reason: result.timedOut ? 'timeout' : 'check-failed',
    gate: gate.name,
    exitCode: result.code,
    summary: `check '${gate.name}' ${how}`,
    log: result.log.slice(-CARD_LOG_CHARS),
    logPath: writeLog(run, result.log),
  };
}

/** Runs the checks in the order of the file, up to the first that fails; null when all pass. */
async function runGates(run: Run): Promise<Failure | null> {
  for (const gate of run.config.gates) {
    throwIfStopped(run);
    await showGate(run, gate, 'running', 0);
    const started = Date.now();
    const left = run.deadline - started;
    run.gateRuns += 1;
    const result = await runCheck(run.programs, {
      command: gate.run,
      cwd: run.folder,
      timeoutMs: Math.min(gate.timeoutMs, left),
      signal: run.signal,
    });
    // A check cut because the drain was stopped or out of time says nothing of the commits.
    if (result.stopped || (result.timedOut && left < gate.timeoutMs)) throwIfStopped({ ...run, deadline: started });
    const passed = result.code === 0 && !result.timedOut;
    await showGate(run, gate, passed ? 'passed' : 'failed', Math.round((Date.now() - started) / 1000));
    if (!passed) return failed(run, gate, result);
  }
  return null;
}

/** The commits of the entries on the tip of the target; the files in conflict when one does not go on. */
async function assemble(run: Run, entries: StoredEntry[]): Promise<Failure | null> {
  await resetScratch(run.repo, run.folder, run.base);
  for (const entry of entries) {
    const files = await applyCommit(run.repo, run.folder, String(entry.commit), run.config.strategy);
    if (files) {
      return { reason: 'conflict', gate: 'merge', exitCode: null, summary: `conflict in ${files.join(', ')}`, log: '', logPath: null };
    }
  }
  return null;
}

/** Marks entries landed with the commit origin has them in; their refs are for the caller to drop. */
export function markLanded(state: State, emit: Emit, ids: string[], landing: { commit: string; batch: number; seconds: number | null }): string[] {
  const { commit, batch, seconds } = landing;
  const now = Date.now();
  return state.entries
    .filter((entry) => ids.includes(entry.id) && entry.state !== 'landed')
    .map((entry) => {
      Object.assign(entry, {
        state: 'landed',
        reason: null,
        summary: null,
        landedCommit: commit,
        finishedAt: now,
        verifySeconds: seconds,
        owner: null,
        ownerExpiresAt: null,
        claim: null,
        card: null,
      });
      emit({ kind: 'landed', entryId: entry.id, batch, commit, durationSeconds: seconds });
      return entryRef(entry.id);
    });
}

/** Whether the push went: false when the target moved meanwhile. */
async function pushed(run: Run, head: string): Promise<boolean> {
  const branch = `refs/heads/${run.target}`;
  // The hook that stops direct pushes lets this one through.
  const { code, stderr } = await run.repo.git(['-c', 'axiboard.queuepush=1', 'push', `--force-with-lease=${branch}:${run.base}`, 'origin', `${head}:${branch}`], run.folder);
  if (code === 0) return true;
  if (!(await fetchTarget(run.repo, run.target))) throw new QueueError('failed', `git push failed: ${stderr.trim().slice(0, 500)}`);
  if (await ok(run.repo.git, run.repo.root, ['merge-base', '--is-ancestor', head, originRef(run.target)])) return true;
  const tip = (await say(run.repo.git, run.repo.root, ['rev-parse', originRef(run.target)])).trim();
  if (tip !== run.base) return false;
  throw new QueueError('failed', `git push failed: ${stderr.trim().slice(0, 500)}`);
}

async function land(run: Run, ids: string[]): Promise<boolean> {
  const head = (await say(run.repo.git, run.folder, ['rev-parse', 'HEAD'])).trim();
  throwIfStopped(run);
  await keep(run.repo, PUSHING_REF, head);
  await updateState(run.repo.dir, (state) => {
    state.pushing = { commit: head, entries: ids };
  });
  const went = await pushed(run, head);
  const seconds = (Date.now() - run.startedAt) / 1000;
  const refs = await updateState(run.repo.dir, (state, emit) => {
    state.pushing = null;
    return went ? markLanded(state, emit, ids, { commit: head, batch: run.batch, seconds }) : [];
  });
  await drop(run.repo, [...refs, PUSHING_REF]);
  if (went) {
    run.base = head;
    run.landed.push(...ids);
  }
  return went;
}

export async function verify(run: Run, entries: StoredEntry[]): Promise<Verdict> {
  throwIfStopped(run);
  // What landed may have changed the check, when the repository keeps its configuration in the branch.
  run.config = parseConfig((await findConfig(run.repo)).text);
  const failure = (await assemble(run, entries)) ?? (await runGates(run));
  if (failure) return { kind: 'failed', failure };
  if (run.config.approve && !run.push) return { kind: 'held' };
  return {
    kind: (await land(
      run,
      entries.map((entry) => entry.id),
    ))
      ? 'landed'
      : 'moved',
  };
}

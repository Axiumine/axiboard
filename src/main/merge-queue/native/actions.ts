// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be asked and done of a queue besides sending and draining: its status, its failures and who has them,
// cancelling and retrying, pausing.

import path from 'path';
import { QueueError } from '../engine';
import type { Claim, ClaimRequest, FailureCard, QueueEntry, QueueStatus } from '../engine';
import { commitOf } from '../worktree-git';
import { findConfig, parseConfig } from './config';
import { isLocked } from './lock';
import { byId, closeAndTell, descendants, heldBy, isFailure, isGone } from './plan';
import { drop, entryRef, keep, originRef } from './repo';
import type { Repo } from './repo';
import { readState, updateState } from './store';
import type { Emit, State, StoredEntry } from './store';
import { cardOf, entryOf } from './views';

const CLAIM_SECONDS = 1800;
const MAX_TRANSFERS = 3;

export const drainLock = (repo: Repo): string => path.join(repo.dir, 'locks', 'drain');

export async function status(repo: Repo, folder: string): Promise<QueueStatus> {
  const { target } = await findConfig(repo);
  const tip = await repo.git(['rev-parse', '--verify', '--quiet', originRef(target)], repo.root);
  const behind = await repo.git(['rev-list', '--count', `HEAD..${originRef(target)}`], folder);
  const state = readState(repo.dir);
  const all = byId(state.entries);
  const blocked = state.entries
    .filter((entry) => entry.state === 'queued')
    .flatMap((entry) => {
      const parent = heldBy(entry, all);
      return parent && !isGone(parent) ? [{ id: entry.id, blockedBy: parent.id }] : [];
    });
  return {
    targetBranch: target,
    targetCommit: tip.code === 0 ? tip.stdout.trim() : null,
    behindTarget: behind.code === 0 ? Number(behind.stdout) : 0,
    paused: state.paused,
    entries: state.entries.map(entryOf),
    // A batch nobody verifies any more is not shown: the next drain takes its entries back.
    batch: state.batch && isLocked(drainLock(repo)) ? state.batch : null,
    blocked,
  };
}

function found(state: State, id: string): StoredEntry {
  const entry = state.entries.find((one) => one.id === id);
  if (!entry) throw new QueueError('not-found', 'The queue has no such entry.');
  return entry;
}

const testing = (): QueueError => new QueueError('refused', 'This entry is being verified now. Wait, or pause the queue.');

function cancelIn(state: State, id: string, emit: Emit): { entry: StoredEntry; too: StoredEntry[]; refs: string[] } {
  const entry = found(state, id);
  if (entry.state === 'landed') throw new QueueError('refused', 'This entry has landed already.');
  if (entry.reason === 'cancelled') throw new QueueError('not-found', 'The queue has no such entry.');
  const too = descendants(state.entries, id).filter((one) => !isGone(one));
  if ([entry, ...too].some((one) => one.state === 'verifying')) throw testing();
  const refs = [closeAndTell(entry, { reason: 'cancelled', summary: 'cancelled by user' }, emit), ...too.map((one) => closeAndTell(one, { reason: 'cancelled', summary: `parent ${id} cancelled` }, emit))];
  return { entry, too, refs };
}

export async function cancel(repo: Repo, id: string): Promise<{ entry: QueueEntry; cancelledToo: string[] }> {
  const { entry, too, refs } = await updateState(repo.dir, (state, emit) => cancelIn(state, id, emit));
  await drop(repo, refs);
  return { entry: entryOf(entry), cancelledToo: too.map((one) => one.id) };
}

const expired = (entry: StoredEntry): boolean => entry.ownerExpiresAt !== null && entry.ownerExpiresAt <= Date.now();

function retryIn(state: State, id: string, emit: Emit): StoredEntry {
  const entry = found(state, id);
  if (entry.state !== 'rejected') throw new QueueError('refused', 'Only a rejected entry can be retried.');
  if (isGone(entry) || expired(entry)) throw new QueueError('refused', 'This entry cannot be taken up again. Submit the commit anew.');
  Object.assign(entry, {
    state: 'queued',
    reason: null,
    summary: null,
    finishedAt: null,
    submittedAt: Date.now(),
    ownerExpiresAt: null,
    claim: null,
    card: null,
  });
  emit({ kind: 'retried', entryId: entry.id, commit: entry.commit });
  return entry;
}

export async function retry(repo: Repo, id: string): Promise<QueueEntry> {
  parseConfig((await findConfig(repo)).text);
  const entry = await updateState(repo.dir, (state, emit) => retryIn(state, id, emit));
  await keep(repo, entryRef(entry.id), await commitOf(repo.git, repo.root, String(entry.commit)));
  return entryOf(entry);
}

/** Whether someone else has claimed the failure, and the claim holds still. */
const taken = (entry: StoredEntry, owner: string): boolean => entry.claim !== null && entry.claim.by !== owner && entry.claim.expiresAt > Date.now();

const held = (holder: string | null): QueueError => new QueueError('claimed', holder ? `This failure is with ${holder}.` : 'This failure is with whoever submitted it.');

/** The failure to claim: the one named, or the oldest of one's own that nobody else has. */
function claimable(state: State, { owner, entryId }: ClaimRequest): StoredEntry | null {
  const failures = state.entries.filter((entry) => isFailure(entry) && entry.card && (entryId === undefined || entry.id === entryId)).sort((a, b) => Number(a.finishedAt) - Number(b.finishedAt));
  // Without a name, what another submitter still owns is left to it.
  const mine = (entry: StoredEntry): boolean => entryId !== undefined || entry.owner === null || entry.owner === owner;
  const free = failures.find((entry) => !expired(entry) && !taken(entry, owner) && mine(entry));
  if (free) return free;
  const other = failures.find((entry) => taken(entry, owner))?.claim;
  if (other) throw held(other.by);
  if (failures.length) throw held(null);
  return null;
}

function claimIn(state: State, request: ClaimRequest, emit: Emit): Claim | null {
  const entry = claimable(state, request);
  if (!entry) return null;
  const { owner, ttlSeconds = CLAIM_SECONDS } = request;
  if (entry.owner !== owner) {
    if (entry.transfers >= MAX_TRANSFERS) throw held(entry.owner);
    entry.transfers += 1;
  }
  const expiresAt = Date.now() + Math.max(1, ttlSeconds) * 1000;
  Object.assign(entry, { owner, claim: { by: owner, expiresAt }, ownerExpiresAt: Math.max(Number(entry.ownerExpiresAt), expiresAt) });
  emit({ kind: 'claimed', entryId: entry.id, commit: entry.commit, detail: `owner=${owner}` });
  return { entryId: entry.id, expiresAt, card: cardOf(entry) };
}

export const claim = (repo: Repo, request: ClaimRequest): Promise<Claim | null> => updateState(repo.dir, (state, emit) => claimIn(state, request, emit));

export function failures(repo: Repo, { entryId, all }: { entryId?: string; all?: boolean } = {}): FailureCard[] {
  const wanted = (entry: StoredEntry): boolean => {
    if (entryId !== undefined) return entry.id === entryId;
    return all === true || entry.claim === null || entry.claim.expiresAt <= Date.now();
  };
  return readState(repo.dir)
    .entries.filter((entry) => isFailure(entry) && wanted(entry))
    .map(cardOf)
    .filter((card) => card !== null);
}

export function setPaused(repo: Repo, paused: boolean): Promise<{ paused: boolean }> {
  return updateState(repo.dir, (state) => {
    state.paused = paused;
    return { paused };
  });
}

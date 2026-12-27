// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A batch that fails is split in two until the commit that fails is found. The first half lands before the second is
// verified, so the target passes its checks whatever landed.

import { present } from '../../../common/present';
import type { BisectionNode } from '../engine';
import { byId, depsReady } from './plan';
import { readState, updateState } from './store';
import type { StoredEntry } from './store';
import { verify } from './verify';
import type { Failure, Run } from './verify';

/** Each entry after what it waits for has landed, or comes before it here. */
function respected(run: Run, entries: StoredEntry[]): boolean {
  const all = byId(readState(run.repo.dir).entries);
  const ready = new Set<string>();
  return entries.every((entry) => {
    const fine = depsReady(entry, all, ready);
    ready.add(entry.id);
    return fine;
  });
}

async function reject(run: Run, entry: StoredEntry, failure: Failure): Promise<void> {
  const { reason, ...card } = failure;
  const now = Date.now();
  await updateState(run.repo.dir, (state, emit) => {
    // It is in verification, so nothing has taken it away.
    const found = present(
      state.entries.find((one) => one.id === entry.id),
      `entry ${entry.id}`,
    );
    Object.assign(found, {
      state: 'rejected',
      reason,
      summary: failure.summary,
      finishedAt: now,
      owner: found.owner ?? found.submittedBy,
      ownerExpiresAt: now + run.config.ownerTtlMs,
      card: { ...card, baseCommit: run.base, at: now },
    });
    emit({ kind: 'rejected', entryId: found.id, batch: run.batch, commit: found.commit, detail: `${reason}: ${failure.summary}` });
  });
  run.rejected.push(entry.id);
}

/** Shows how the search goes, in the batch of the state. */
async function show(run: Run, tree: BisectionNode): Promise<void> {
  await updateState(run.repo.dir, (state) => {
    present(state.batch, 'batch').bisection = tree;
  });
}

interface Search {
  run: Run;
  tree: BisectionNode;
  /** The batch stops: what is left goes back to the queue. */
  stop: 'held' | 'moved' | null;
}

async function split(search: Search, entries: StoredEntry[], node: BisectionNode): Promise<void> {
  const middle = Math.floor(entries.length / 2);
  const halves = [entries.slice(0, middle), entries.slice(middle)];
  node.outcome = 'split';
  node.children = halves.map((half) => ({ entries: half.map((entry) => entry.id), outcome: 'testing' as const, children: [] }));
  const children = node.children;
  for (const [at, half] of halves.entries()) await isolate(search, half, present(children.at(at), 'half'));
}

async function isolate(search: Search, entries: StoredEntry[], node: BisectionNode): Promise<void> {
  if (search.stop) return;
  const alone = entries.length === 1 ? entries.at(0) : undefined;
  await show(search.run, search.tree);
  if (!respected(search.run, entries)) {
    // What it waits for was rejected in this batch: it stays in the queue.
    if (alone) node.outcome = 'other';
    else await split(search, entries, node);
    return;
  }
  const verdict = await verify(search.run, entries);
  if (verdict.kind === 'landed') node.outcome = 'landed';
  else if (verdict.kind !== 'failed') search.stop = verdict.kind;
  else if (!alone) await split(search, entries, node);
  else {
    node.outcome = 'rejected';
    await reject(search.run, alone, verdict.failure);
  }
}

/** Lands what passes of the batch and rejects what fails. */
export async function bisect(run: Run, entries: StoredEntry[]): Promise<'held' | 'moved' | null> {
  const tree: BisectionNode = { entries: entries.map((entry) => entry.id), outcome: 'testing', children: [] };
  const search: Search = { run, tree, stop: null };
  await isolate(search, entries, tree);
  await show(run, tree);
  return search.stop;
}

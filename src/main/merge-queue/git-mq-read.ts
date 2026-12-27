// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-mq's JSON as Axiboard's types. Its format is version 0.1: unknown fields are left out, missing ones are empty.

import { fieldsOf, isList } from '../../common/unknown-values';
import type { ActiveBatch, BisectionNode, DrainResult, EntryState, QueueEntry, QueueEvent, QueueStatus, RejectReason, Submission } from './engine';
import { listOf, numberOf, textOf, textsOf, timeOf } from './git-mq-fields';

const STATES: Record<string, EntryState> = { queued: 'queued', testing: 'verifying', landed: 'landed', quarantined: 'rejected' };
const REASONS: Record<string, RejectReason> = {
  gate_failed: 'check-failed',
  rebase_conflict: 'conflict',
  dep_failed: 'dependency',
  dep_cycle: 'dependency',
  timeout: 'timeout',
  cancelled: 'cancelled',
  abandoned: 'abandoned',
};
const OUTCOMES: Record<string, BisectionNode['outcome']> = {
  testing: 'testing',
  landed: 'landed',
  quarantined: 'rejected',
  scope_quarantined: 'rejected',
  bisected: 'split',
  scope_partitioned: 'split',
};
const EVENTS: Record<string, QueueEvent['kind']> = {
  submitted: 'submitted',
  landed: 'landed',
  quarantined: 'rejected',
  retried: 'retried',
  claimed: 'claimed',
  cancelled: 'cancelled',
};

/** `table[key]`, for a key the program chose: not one of the object's own is `otherwise`. */
function lookUp<T>(table: Record<string, T>, key: unknown, otherwise: T): T {
  return (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined) ?? otherwise;
}

export function readReason(value: unknown): RejectReason {
  return lookUp(REASONS, value, 'unknown');
}

/** An entry of the queue; null when it has no id. */
export function readEntry(value: unknown): QueueEntry | null {
  const item = fieldsOf(value);
  const id = textOf(item.id);
  if (!id) return null;
  const { state: name, reason } = fieldsOf(item.state);
  const state = lookUp(STATES, name, 'unknown');
  return {
    id,
    state,
    name: textOf(item.slug) ?? id,
    title: textOf(item.title),
    branch: textOf(item.branch),
    commit: textOf(item.sha),
    reason: state === 'rejected' ? readReason(reason) : null,
    summary: textOf(item.failure_summary),
    submittedAt: timeOf(item.submitted_at),
    finishedAt: timeOf(item.finished_at),
    landedCommit: textOf(item.landed_sha),
    verifySeconds: numberOf(item.verify_secs),
    submittedBy: textOf(item.submitted_by),
    session: textOf(item.session),
    after: textsOf(item.after),
    owner: textOf(item.owner),
    ownerExpiresAt: timeOf(item.owner_expires_at),
  };
}

function readBisection(value: unknown, depth = 0): BisectionNode | null {
  const node = fieldsOf(value);
  if (!isList(node.items) || depth > 16) return null;
  const children = listOf(node.children)
    .map((child) => readBisection(child, depth + 1))
    .filter((child) => child !== null);
  return { entries: textsOf(node.items), outcome: lookUp(OUTCOMES, node.outcome, 'other'), children };
}

function readBatch(value: unknown): ActiveBatch | null {
  const batch = fieldsOf(value);
  const number = numberOf(batch.batch_number);
  if (number === null) return null;
  const gates = listOf(batch.gates)
    .map(fieldsOf)
    .map((gate) => ({
      name: textOf(gate.name) ?? '',
      status: textOf(gate.status) ?? '',
      elapsedSeconds: numberOf(gate.elapsed_secs) ?? 0,
    }));
  return {
    number,
    gates,
    entries: textsOf(batch.items),
    baseCommit: textOf(batch.base_sha),
    startedAt: timeOf(batch.started_at),
    currentGate: textOf(batch.current_gate),
    bisection: readBisection(batch.bisect_tree),
  };
}

export function readStatus(value: unknown): QueueStatus {
  const status = fieldsOf(value);
  const blocked = listOf(status.blocked)
    .map(fieldsOf)
    .map((row) => ({ id: textOf(row.item_id) ?? '', blockedBy: textOf(row.blocked_by) ?? '' }));
  return {
    targetBranch: textOf(status.target_branch) ?? '',
    targetCommit: textOf(status.target_sha),
    behindTarget: numberOf(status.behind_target) ?? 0,
    paused: status.paused === true,
    entries: listOf(status.items)
      .map(readEntry)
      .filter((entry) => entry !== null),
    batch: readBatch(status.active_batch),
    blocked: blocked.filter((row) => row.id),
  };
}

export function readSubmission(value: unknown): Submission | null {
  const entry = readEntry(value);
  if (!entry) return null;
  const overlaps = listOf(fieldsOf(value).overlaps)
    .map(fieldsOf)
    .map((row) => ({ entryId: textOf(row.item_id) ?? '', files: textsOf(row.files) }));
  return { id: entry.id, name: entry.name, commit: entry.commit, overlaps };
}

export function readDrain(value: unknown): DrainResult {
  const drain = fieldsOf(value);
  return {
    batch: numberOf(drain.batch_number),
    targetCommit: textOf(drain.target_sha),
    landed: textsOf(drain.landed),
    rejected: textsOf(drain.quarantined),
    gateRuns: numberOf(drain.verify_calls) ?? 0,
    paused: drain.paused === true,
    awaitingApproval: drain.pending_approval === true,
  };
}

/** The lines of events.jsonl; one that is cut or not JSON is left out. */
export function readEvents(text: string): QueueEvent[] {
  const events: QueueEvent[] = [];
  for (const line of text.split('\n')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const event = fieldsOf(parsed);
    if (!textOf(event.kind)) continue;
    events.push({
      at: timeOf(event.ts),
      kind: lookUp(EVENTS, event.kind, 'other'),
      entryId: textOf(event.item_id),
      batch: numberOf(event.batch_number),
      commit: textOf(event.sha),
      durationSeconds: numberOf(event.duration_secs),
      detail: textOf(event.detail),
    });
  }
  return events;
}

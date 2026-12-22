// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine answers about its entries: without what it keeps for itself, and each failure as the card an agent
// gets, cleaned and cut like the other engine's.

import type { FailureCard, QueueEntry, RejectReason } from '../engine';
import { readCard } from '../git-mq-card';
import type { StoredEntry } from './store';

/** The fields of a stored entry that are the engine's own. */
const OWN = new Set(['priority', 'transfers', 'claim', 'card']);

export function entryOf(entry: StoredEntry): QueueEntry {
  return Object.fromEntries(Object.entries(entry).filter(([name]) => !OWN.has(name))) as unknown as QueueEntry;
}

/** The words the card's reader takes. */
const REASONS: Partial<Record<RejectReason, string>> = {
  'check-failed': 'gate_failed', conflict: 'rebase_conflict', timeout: 'timeout', dependency: 'dep_cycle',
};

const seconds = (time: number | null): number | null => (time === null ? null : time / 1000);

/** The card of a failure; null for an entry without one. */
export function cardOf(entry: StoredEntry): FailureCard | null {
  const { card } = entry;
  if (!card) return null;
  return readCard({
    item_id: entry.id, slug: entry.name, reason: REASONS[entry.reason ?? 'unknown'], sha: entry.commit, branch: entry.branch,
    session: entry.session, owner: entry.owner, owner_expires_at: seconds(entry.ownerExpiresAt),
    gate: card.gate, exit_code: card.exitCode, summary: card.summary, tail: card.log, log_path: card.logPath,
    base_sha: card.baseCommit, timestamp: seconds(card.at),
  });
}

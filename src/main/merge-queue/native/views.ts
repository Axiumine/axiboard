// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine answers about its entries: without what it keeps for itself, and each failure as the card an agent
// gets, cleaned and cut like the other engine's.

import type { FailureCard, QueueEntry, RejectReason } from '../engine';
import { readCard } from '../git-mq-card';
import type { StoredEntry } from './store';

/** The entry without the fields that are the engine's own. */
export function entryOf(entry: StoredEntry): QueueEntry {
  const shown: QueueEntry & Partial<StoredEntry> = { ...entry };
  delete shown.priority;
  delete shown.transfers;
  delete shown.claim;
  delete shown.card;
  return shown;
}

/** The words the card's reader takes. */
const REASONS = new Map<RejectReason | null, string>([
  ['check-failed', 'gate_failed'],
  ['conflict', 'rebase_conflict'],
  ['timeout', 'timeout'],
]);

/** The card's reader takes seconds. */
const seconds = (time: number | null): number => Number(time) / 1000;

/** The card of a failure; null for an entry without one. */
export function cardOf(entry: StoredEntry): FailureCard | null {
  const { card } = entry;
  if (!card) return null;
  return readCard({
    item_id: entry.id,
    slug: entry.name,
    reason: REASONS.get(entry.reason),
    sha: entry.commit,
    branch: entry.branch,
    session: entry.session,
    owner: entry.owner,
    owner_expires_at: seconds(entry.ownerExpiresAt),
    gate: card.gate,
    exit_code: card.exitCode,
    summary: card.summary,
    tail: card.log,
    log_path: card.logPath,
    base_sha: card.baseCommit,
    timestamp: seconds(card.at),
  });
}

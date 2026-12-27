// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// what-waits.ts — what waits for the user among the sessions and in the factory: the one rule that every widget goes by, so
// that no two of them count it in different ways. Which sessions ask is told by the main process (the source `waiting`).
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { needsYou, prReady } from '../factory-board-model';
import type { OpenJob } from './sources-factory';
import type { WaitingItem } from './sources-sessions';
import type { Figure } from './types';

/** What a session cannot go on without comes first: a yes or a no; then an answer, or a look at what it did. */
const RANKS: Readonly<Record<WaitingItem['kind'], 1 | 2>> = { confirmation: 1, permission: 1, question: 2, plan: 2, diff: 2, attention: 2 };

const rankOf = ({ kind }: WaitingItem): 1 | 2 => RANKS[kind];

/** The one that waits for longest comes first; one that does not say since when comes last. */
const byAge = (a: WaitingItem, b: WaitingItem): number => (a.askedAt ?? Infinity) - (b.askedAt ?? Infinity) || 0;

/** An app outside Axiboard asks, and has no session: its question shows by itself. */
const isOfApp = (item: WaitingItem): boolean => item.kind === 'confirmation' && !!item.confirmation.client;

/** Who asks, each session and each app once, with the first of its reasons. */
function askersOf(items: readonly WaitingItem[]): WaitingItem[] {
  const asking = new Map<string, WaitingItem>();
  for (const item of [...items].sort((a, b) => rankOf(a) - rankOf(b) || byAge(a, b))) if (!asking.has(item.sessionId)) asking.set(item.sessionId, item);
  return [...asking.values()];
}

/**
 * What the number of those that ask opens: the one that waits for longest. Not their group in the list of the sessions,
 * which goes by the signs of the terminals: a session that was looked at and has no answer yet is not in it any more.
 */
function openAsking(items: readonly WaitingItem[]): Pick<Figure, 'open' | 'hint'> {
  if (!items.length) return { open: { op: 'open-sessions', step: 'attention' } };
  const longest = items
    .filter((item) => !isOfApp(item))
    .sort(byAge)
    .at(0);
  if (!longest) return { hint: 'An app outside Axiboard asks, in a question of its own' };
  return { hint: items.length > 1 ? 'Opens the session that waits for longest' : 'Opens it', open: { op: 'open-session', id: longest.sessionId } };
}

/** The jobs with a question or a decision for the user, then those with a pull request or a branch to merge. */
const jobsThatWait = (jobs: readonly OpenJob[]): OpenJob[] => [...needsYou(jobs), ...prReady(jobs)];

export { askersOf, byAge, isOfApp, jobsThatWait, openAsking, rankOf };

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// needs.ts — everything that waits for the user in a project, from every tab, in one list: what stops a session first, and
// in each group what waits for longest. Each row is the one of its own widget, and does the same.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from './catalog';
import { gapsIn, joinedView, type Gaps } from './gaps';
import type { RepoPart, SourceName } from './sources';
import type { OpenJob } from './sources-factory';
import type { MineItem, OpenMine } from './sources-forge';
import type { Row, WidgetView } from './types';
import { softSource } from './view-state';
import { askersOf, isOfApp, jobsThatWait, rankOf } from './what-waits';
import { agoText } from './when';
import type { WidgetDef, WidgetInput } from './widget';
import { isPullOf, needRow } from './widgets/factory';
import { checksSign, isOpenMine, pullRow, reviewRow } from './widgets/forge';
import { joined, timeIn, toldOf, underneath } from './widgets/forge-words';
import { numberText } from './widgets/git-words';
import { isLeft, rejectedRow } from './widgets/queue';
import { waitingRow } from './widgets/sessions';
import { setupRow } from './widgets/settings';

/**
 * Something that waits, and its place: 1 a yes or a permission, 2 an answer, 3 the factory, 4 a rejected commit, 5 a pull
 * request of the user's to mend, 6 one to review, 7 one to merge, 8 the agents' setup.
 */
interface Need {
  place: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  /** Since when; null when nobody says. */
  at: number | null;
  /** The tab it comes from. */
  from: string;
  row: Row;
}

function sessionNeeds(input: WidgetInput): Need[] {
  return askersOf(softSource(input, 'waiting')?.items ?? []).map((item) => ({ place: rankOf(item), at: item.askedAt ?? null, from: isOfApp(item) ? 'Apps' : 'Sessions', row: waitingRow(item, input.now) }));
}

const factoryNeeds = (jobs: readonly OpenJob[], now: number): Need[] => jobsThatWait(jobs).map((job) => ({ place: 3, at: job.since, from: 'Factory', row: needRow(job, now) }));

function queueNeeds(input: WidgetInput): Need[] {
  const items = softSource(input, 'queue')?.items ?? [];
  return items.filter(isLeft).map((item) => ({ place: 4, at: item.since, from: 'Queue', row: rejectedRow(item, input.now) }));
}

/** Null for one that waits for others: for its checks, or for a review of theirs. */
function placeOf(pull: OpenMine): 5 | 6 | 7 | null {
  if (pull.role === 'review') return 6;
  const checks = checksSign(pull)?.tone;
  if (checks === 'bad' || pull.review === 'CHANGES_REQUESTED') return 5;
  return pull.review === 'APPROVED' && !pull.draft && checks !== 'busy' ? 7 : null;
}

/** One of a job of the factory is told with the job, which mends it or asks for it to be merged. */
function pullNeeds(input: WidgetInput, jobs: readonly OpenJob[]): Need[] {
  const { parts } = softSource(input, 'mine') ?? { parts: [] };
  const drawing = { told: toldOf(parts), now: input.now, icon: 'pull' as const };
  const needOf = (pull: MineItem, part: RepoPart<MineItem>): Need | [] => {
    const place = isOpenMine(pull) && !jobs.some((job) => isPullOf(job, part, pull.number)) ? placeOf(pull) : null;
    if (!place || !isOpenMine(pull)) return [];
    const row = place === 6 ? reviewRow(pull, part, drawing) : underneath(pullRow(pull, part, drawing));
    return { place, at: timeIn(pull.createdAt) || null, from: 'Git', row };
  };
  return parts.flatMap((part) => part.items.flatMap((pull) => needOf(pull, part)));
}

const setupNeeds = (input: WidgetInput): Need[] => (softSource(input, 'setup')?.folders ?? []).map((folder) => ({ place: 8, at: null, from: 'Settings', row: setupRow(folder) }));

const inOrder = (a: Need, b: Need): number => a.place - b.place || (a.at ?? Infinity) - (b.at ?? Infinity) || 0;

/** What waits for the user, of what could be read. A session stands once, for the first of its reasons, and so does a pull request. */
function needsOf(input: WidgetInput): Need[] {
  const jobs = softSource(input, 'factory')?.jobs ?? [];
  return [...sessionNeeds(input), ...factoryNeeds(jobs, input.now), ...queueNeeds(input), ...pullNeeds(input, jobs), ...setupNeeds(input)].sort(inOrder);
}

const NEEDS_SOURCES = ['waiting', 'factory', 'queue', 'mine', 'setup'] as const satisfies readonly SourceName[];
/** These are read on the computer, at once: a list without them would be another one a moment later. */
const AT_ONCE = ['waiting', 'factory', 'queue', 'setup'] as const satisfies readonly SourceName[];

/** What waits for the user and what is missing from it, or null while it is not known yet; `isLeast` when there may be more. */
function readNeeds(input: WidgetInput): { needs: Need[]; gaps: Gaps; isLeast: boolean } | null {
  if (AT_ONCE.some((name) => !input.sources[name])) return null;
  const gaps = gapsIn(input, NEEDS_SOURCES);
  const isLeast = gaps.reading.length > 0 || !!gaps.trouble || !!softSource(input, 'mine')?.parts.some(({ isCut }) => isCut);
  return { needs: needsOf(input), gaps, isLeast };
}

function needsView(input: WidgetInput): WidgetView {
  const read = readNeeds(input);
  if (!read) return { state: 'loading' };
  const { gaps, isLeast } = read;
  const rows = read.needs.map(({ from, at, row }): Row => ({ ...row, key: `${from}:${row.key}`, meta: joined([from, agoText(at, input.now)]) }));
  return joinedView({ rows, none: 'Nothing needs you', count: `${numberText(rows.length)}${isLeast ? '+' : ''} waiting`, ...(isLeast && { isLeast }) }, gaps);
}

const needs: WidgetDef = { ...CATALOG.needs, sources: NEEDS_SOURCES, shape: 'rows', view: needsView };

export type { Need };
export { inOrder, NEEDS_SOURCES, needs, needsOf, readNeeds };

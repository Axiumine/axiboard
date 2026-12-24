// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many commits were made on each day of the last 26 weeks, by the computer's date. The day of a commit is the one it
// was written on: a rebase does not move it. A day begins at its midnight, and not 24 hours after the one before: on two
// of them a year the clock changes. A commit counts once, however many branches, worktrees and clones it is in: they are
// told apart by their hash.
import type { DayCount } from '../../../shared/src/overview/sources-git';
import { readHg } from '../hg-exec';
import { EVERY_BRANCH, readEach, type Within } from './git-read';

const WEEKS = 26;
const DAY_MS = 86_400_000;
const HG_MS = 15_000;

const two = (value: number): string => String(value).padStart(2, '0');

/** “2026-12-23” where the computer is. */
const nameOf = (at: Date): string => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

/** How many commits of a repository each day had, by its place among the days. */
type Counts = Map<number, number>;

/** The days of one read, with the commits that were counted. */
export interface DayCounter {
  /** The first of the days, a Monday, and today. */
  from: string;
  today: string;
  /** When the first day begins, in seconds. */
  since: number;
  /** Counts a commit of a repository, unless another one had it; `at` is in seconds. One of another day is passed over. */
  add: (counts: Counts, hash: string, at: number) => void;
  /** The days that have commits, in their order, and how many they are in all. */
  read: (counts: Counts) => { items: DayCount[]; total: number };
}

export function createCounter(now: number): DayCounter {
  const today = new Date(now);
  const sinceMonday = (today.getDay() + 6) % 7;
  const before = sinceMonday + 7 * (WEEKS - 1);
  const dayAt = (place: number): Date => new Date(today.getFullYear(), today.getMonth(), today.getDate() - before + place);
  const days = Array.from({ length: before + 1 }, (_, place) => dayAt(place));
  // Where each day begins and, last, where today ends.
  const starts = [...days, dayAt(before + 1)].map(day => day.getTime());
  const names = days.map(nameOf);
  const seen = new Set<string>();
  const startOf = (place: number): number => starts[place] ?? Infinity;

  function placeOf(ms: number): number | null {
    if (!(ms >= startOf(0) && ms < startOf(days.length))) return null;
    let place = Math.min(days.length - 1, Math.floor((ms - startOf(0)) / DAY_MS));
    while (startOf(place) > ms) place -= 1;
    while (startOf(place + 1) <= ms) place += 1;
    return place;
  }

  return {
    from: names[0] ?? '',
    today: nameOf(today),
    since: Math.floor(startOf(0) / 1000),
    add(counts, hash, at) {
      const place = placeOf(at * 1000);
      if (place === null || seen.has(hash)) return;
      seen.add(hash);
      counts.set(place, (counts.get(place) ?? 0) + 1);
    },
    read(counts) {
      const items = names.flatMap((day, place) => {
        const count = counts.get(place);
        return count === undefined ? [] : [{ day, count }];
      });
      return { items, total: items.reduce((sum, { count }) => sum + count, 0) };
    },
  };
}

/** Every commit of a git repository. It asks from when each was made last, which is never before it was written. */
export async function gitDays(dir: string, { since, add, read }: DayCounter, within: Within): Promise<ReturnType<DayCounter['read']>> {
  const counts: Counts = new Map();
  await within(() => readEach(dir, ['log', '-z', '--format=%H %at', `--since=${since}`, ...EVERY_BRANCH], (record) => {
    const space = record.indexOf(' ');
    add(counts, record.slice(0, space), Number(record.slice(space + 1)));
  }));
  return read(counts);
}

/** Every changeset of a Mercurial repository, which has one date for each. */
export async function hgDays(dir: string, { since, add, read }: DayCounter, within: Within): Promise<ReturnType<DayCounter['read']>> {
  const counts: Counts = new Map();
  const text = await within(() => readHg(['log', `--date=>${since} 0`, '--template={node} {date|hgdate}\\n'], dir, { timeoutMs: HG_MS }));
  for (const line of text.split('\n')) {
    const [hash = '', at] = line.split(' ');
    if (hash) add(counts, hash, Number(at));
  }
  return read(counts);
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-parts.ts — reading the value of a source made of one part for each repository (RepoPart in sources.ts), and
// saying what is missing from it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { SOURCE_LABELS, type RepoPart, type SourceName } from './sources';
import type { ReadyView, Trouble } from './types';
import { clockText } from './when';

type FailedPart<T> = RepoPart<T> & Required<Pick<RepoPart<T>, 'failed'>>;

/** All the items, in the order of the repositories; those of a part that failed are its earlier ones. */
function itemsOf<T>(parts: readonly RepoPart<T>[]): T[] {
  return parts.flatMap(({ items }) => items);
}

/** How many there are in all. A repository that was never read, or only in part, may have any number: then only the least is known, and 0 is not a number to show. */
type PartsTotal = { isWhole: true; count: number } | { isWhole: false; atLeast: number };

/** How many there are, more than the items when a repository has too many to list. */
function totalOf(parts: readonly RepoPart<unknown>[]): PartsTotal {
  const read = parts.filter(({ readAt }) => readAt !== null);
  const count = read.reduce((sum, { total }) => sum + total, 0);
  return read.length === parts.length && !read.some(({ isCut }) => isCut) ? { isWhole: true, count } : { isWhole: false, atLeast: count };
}

/** The parts whose last try did not work, each with why. */
function failedParts<T>(parts: readonly RepoPart<T>[]): FailedPart<T>[] {
  return parts.filter((part): part is FailedPart<T> => part.failed !== undefined);
}

/** “1 of 3 repositories could not be read”; a service nobody is signed in to is one part, and is called by its name. */
function troubleText(failed: readonly FailedPart<unknown>[], parts: readonly RepoPart<unknown>[], source: SourceName): string {
  if (parts.length === 1) return `Could not read ${SOURCE_LABELS[source]}`;
  const services = failed.filter(({ repoPath }) => !repoPath).map(({ name }) => name);
  if (services.length === failed.length) return `${services.join(' and ')} could not be read`;
  return `${failed.length} of ${parts.length} repositories could not be read`;
}

/** Why, once for the parts that say the same: “shop, shop-api: GitHub's limit of requests is used up.” */
function reasonsOf(failed: readonly FailedPart<unknown>[]): string {
  const byReason = new Map<string, string[]>();
  for (const {
    name,
    failed: { message },
  } of failed)
    byReason.set(message, [...(byReason.get(message) ?? []), name]);
  return [...byReason].map(([message, names]) => `${names.join(', ')}: ${message}`).join('\n');
}

/** What could not be read of a source made of parts, with a button to read it again; none when everything was read. */
function troubleOf(parts: readonly RepoPart<unknown>[], source: SourceName): (Trouble & { why: string }) | undefined {
  const failed = failedParts(parts);
  if (!failed.length) return undefined;
  return { text: troubleText(failed, parts, source), why: reasonsOf(failed), act: { label: 'Retry', action: { op: 'read-again', sources: [source] } } };
}

/** When the items shown of a part were read, when that is not now: “as of 14:05”. */
function partTime({ failed, readAt }: RepoPart<unknown>, now: number): string {
  return failed && readAt !== null ? `as of ${clockText(readAt, now)}` : '';
}

/** When the earlier items of the parts that failed were read. */
function timesOf(parts: readonly RepoPart<unknown>[]): number[] {
  return failedParts(parts).flatMap(({ items, readAt }) => (items.length > 0 && readAt !== null ? readAt : []));
}

/** What a view of rows says of all the parts: how many there are, the oldest time of those that failed, and what is missing. */
function partsSummary(parts: readonly RepoPart<unknown>[], source: SourceName, noun: string): Pick<ReadyView, 'isLeast' | 'asOf' | 'trouble'> & { count: string; total: number } {
  const total = totalOf(parts);
  const known = total.isWhole ? total.count : total.atLeast;
  const trouble = troubleOf(parts, source);
  const times = timesOf(parts);
  return {
    count: `${known.toLocaleString('en-US')}${total.isWhole ? '' : '+'} ${noun}`,
    total: known,
    ...(!total.isWhole && { isLeast: true }),
    ...(times.length > 0 && { asOf: Math.min(...times) }),
    ...(trouble && { trouble }),
  };
}

export type { PartsTotal };
export { failedParts, itemsOf, partsSummary, partTime, timesOf, totalOf, troubleOf };

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-parts.ts — reading the value of a source made of one part for each repository (RepoPart in sources.ts).
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { RepoPart } from './sources';

type FailedPart<T> = RepoPart<T> & Required<Pick<RepoPart<T>, 'failed'>>;

/** All the items, in the order of the repositories; those of a part that failed are its earlier ones. */
function itemsOf<T>(parts: readonly RepoPart<T>[]): T[] {
  return parts.flatMap(({ items }) => items);
}

/** How many there are in all. A repository that was never read may have any number: then only the least is known, and 0 is not a number to show. */
type PartsTotal = { isWhole: true; count: number } | { isWhole: false; atLeast: number };

/** How many there are, more than the items when a repository has too many to list. */
function totalOf(parts: readonly RepoPart<unknown>[]): PartsTotal {
  const read = parts.filter(({ readAt }) => readAt !== null);
  const count = read.reduce((sum, { total }) => sum + total, 0);
  return read.length === parts.length ? { isWhole: true, count } : { isWhole: false, atLeast: count };
}

/** The parts whose last try did not work, each with why. */
function failedParts<T>(parts: readonly RepoPart<T>[]): FailedPart<T>[] {
  return parts.filter((part): part is FailedPart<T> => part.failed !== undefined);
}

export type { PartsTotal };
export { failedParts, itemsOf, totalOf };

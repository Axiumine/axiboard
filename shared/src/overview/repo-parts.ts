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

/** How many there are, more than the items when a repository has too many to list; null when none was ever read. */
function totalOf(parts: readonly RepoPart<unknown>[]): number | null {
  const read = parts.filter(({ readAt }) => readAt !== null);
  return read.length ? read.reduce((sum, { total }) => sum + total, 0) : null;
}

/** The parts whose last try did not work, each with why. */
function failedParts<T>(parts: readonly RepoPart<T>[]): FailedPart<T>[] {
  return parts.filter((part): part is FailedPart<T> => part.failed !== undefined);
}

export { failedParts, itemsOf, totalOf };

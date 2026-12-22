// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of the tables of calls of views/project-page (shell-calls, tabs-calls, shell-page, tabs-page): the entries
// of such a table as functions that take anything, so a test calls each one with the same arguments.

/** An entry of a table of calls, as the test calls it. */
export type Forward = (...args: unknown[]) => unknown;

function isForward(value: unknown): value is Forward {
  return typeof value === 'function';
}

/** The functions of `table`, each with its name, in the order of the table. */
export function forwardEntries(table: Record<string, unknown>): Array<[string, Forward]> {
  const entries: Array<[string, Forward]> = [];
  for (const [name, value] of Object.entries(table)) {
    if (isForward(value)) entries.push([name, value]);
  }
  return entries;
}

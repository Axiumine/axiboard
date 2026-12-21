// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stand-ins a test gives the code under it, typed once here (the overload says what the value stands for), so the
// tests need no `as`.

/** `members` standing for a whole T: what a test gives is checked against T, what it leaves out is not there. */
export function partly<T extends object>(members: Partial<T>): T;
export function partly(members: object): object {
  return members;
}

/**
 * A value whose type the test states and nothing checks: an input of the wrong shape on purpose, or a page global or a
 * module of the harness that nothing declares.
 */
export function unchecked<T>(value: unknown, ...like: T[]): T; // `like`: an example of the type, where nothing else tells it
export function unchecked(value: unknown): unknown {
  return value;
}

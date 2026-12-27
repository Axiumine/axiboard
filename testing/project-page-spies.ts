// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Spies for the tests of views/project-page whose modules are only tables of calls to other modules: one named spy for
// each name, typed so that a test reads the arguments of a call as `unknown` (a bare `vi.fn()` types them `any`).
import { vi } from 'vitest';
import type { Mock } from 'vitest';

/** A spy that takes anything and gives anything: what it was given is `unknown` to the test that reads it. */
export type Spy = Mock<(...args: unknown[]) => unknown>;

/** One `vi.fn()` for each name, by name. */
export function spies<N extends string>(...names: N[]): Record<N, Spy>;
export function spies(...names: string[]): Record<string, Spy> {
  return Object.fromEntries(names.map((name) => [name, vi.fn<(...args: unknown[]) => unknown>()]));
}

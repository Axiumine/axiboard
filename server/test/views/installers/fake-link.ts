// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Link that answers from a table and notes what was asked.
import type { Link } from '../../../src/link/link';

export interface FakeLink {
  readonly link: Link;
  /** Every call, as [method, ...params]. */
  readonly calls: unknown[][];
}

/** A function answers with its result, anything else is the answer. A method `has` says no to is one without an answer. */
export function fakeLink(answers: Record<string, unknown>): FakeLink {
  const calls: unknown[][] = [];
  const request = async (method: string, ...params: unknown[]): Promise<unknown> => {
    calls.push([method, ...params]);
    const answer = answers[method];
    return typeof answer === 'function' ? (answer as (...given: unknown[]) => unknown)(...params) : answer;
  };
  const has = (method: string): boolean => method in answers;
  return { link: { request, has } as unknown as Link, calls };
}

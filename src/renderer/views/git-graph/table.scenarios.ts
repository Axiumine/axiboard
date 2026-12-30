// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project, the state and the rows of the Git Graph table's coverage tests (table.coverage-a and -c).
import { unchecked } from '../../../../testing/stand-in';
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { GgDrawContext } from './root';
import { gitGraphState } from './state';
import type { GgProject, GgRow, GgState } from './types';

/** The element of a list at `index`, or a failing test that names the place (a read that is safe under noUncheckedIndexedAccess). */
export function at<T>(list: ArrayLike<T>, index: number): T {
  const found = Array.from(list).at(index);
  if (found === undefined) throw new Error(`Nothing at ${index} of ${list.length}`);
  return found;
}

export const project: GgProject = { id: 'p1', name: 'proj', path: '/w/proj' };
export const REPOS = [
  { path: '/w/a', git: true },
  { path: '/w/b', git: true },
];

/** `base` with the fields of `extra`; one given as undefined is left out of it. */
export function rowOf(base: GgRow, extra: { [K in keyof GgRow]?: GgRow[K] | undefined }): GgRow {
  const given: Record<string, unknown> = Object.fromEntries(Object.entries(extra).filter(([, value]) => value !== undefined));
  const left = new Set(Object.keys(extra).filter((key) => extra[key] === undefined));
  const kept: Record<string, unknown> = Object.fromEntries(Object.entries(base).filter(([key]) => !left.has(key)));
  return { ...kept, ...given, hash: base.hash };
}

/** A row of the table, a commit by Ada. */
export const row = (hash: string, extra: { [K in keyof GgRow]?: GgRow[K] | undefined } = {}): GgRow =>
  rowOf(
    {
      hash,
      shortHash: hash.slice(0, 7),
      kind: 'commit',
      parents: [],
      subject: `subject ${hash}`,
      authorName: 'Ada',
      authorEmail: 'Ada@Example.org',
      authorDate: '2026-01-02T03:04:00Z',
      commitDate: '2027-02-03T04:05:00Z',
    },
    extra,
  );

let n = 0;
/** A fresh state of its own project (the states are kept by project id). */
export function makeState(rows: GgRow[] = []): GgState {
  const state = gitGraphState(`table-cov-${n++}`);
  state.repositories = unchecked<GgState['repositories']>(REPOS.slice(0, 1));
  state.selectedRepo = '/w/a';
  state.rows = rows;
  state.layout = rows.map((_, i) => ({ lane: 0, colorIndex: i, edges: [] }));
  return state;
}

export function wrap(node: ReactElement, state: GgState, body: HTMLElement = document.body, draw = 1): ReactElement {
  return createElement(GgDrawContext.Provider, { value: { project, state, body, draw } }, node);
}

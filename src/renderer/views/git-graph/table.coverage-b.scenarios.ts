// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project, the state and the rows of table.coverage-b.test.tsx and table.coverage-d.test.tsx.
import { gitGraphState } from './state';
import { rowOf } from './table.scenarios';
import type { GgProject, GgRow, GgState } from './types';

export const project: GgProject = { id: 'p1', name: 'proj', path: '/w/proj' };
export const REPOS = [
  { path: '/w/a', git: true, colorKey: 'ka' },
  { path: '/w/b', git: true },
];
export const row = (hash: string, extra: { [K in keyof GgRow]?: GgRow[K] | undefined } = {}): GgRow => rowOf({ hash, shortHash: hash.slice(0, 7), kind: 'commit', parents: [], subject: `subject ${hash}` }, extra);

let n = 0;
export function makeState(rows: GgRow[] = []): GgState {
  const state = gitGraphState(`table-b-${n++}`);
  state.repositories = REPOS;
  state.selectedRepo = '/w/a';
  state.rows = rows;
  state.layout = rows.map((_, i) => ({ lane: 0, colorIndex: i, edges: [] }));
  return state;
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Git Graph tab state for a test (apart from kit.ts, so a test may mock state.ts).
import { gitGraphState, gitGraphTabState } from '../../src/renderer/views/git-graph/state';
import type { GgState } from '../../src/renderer/views/git-graph/types';

let count = 0;

/** The state of a tab never opened, with `fields` over it (which a test may give wrong); kept nowhere. */
export function stateWith(fields: object = {}): GgState {
  count += 1;
  const id = `test-state-${count}`;
  const state = Object.assign(gitGraphState(id), fields);
  gitGraphTabState.delete(id);
  return state;
}

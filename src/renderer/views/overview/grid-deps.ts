// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview's grid takes from the rest of the page, filled in once when the page starts (grid-island.ts): the
// project page draws the grid, so the grid cannot import what opens the project page's tabs without closing a cycle.
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Action } from '../../../../shared/src/overview/types';
import type { PProject } from '../projects/types';
import type { ActionFrom } from './bodies/parts';

/** What was pressed, and the sources of its widget: they are read again when what it shows is no longer there. */
export type ActionOrigin = ActionFrom & { sources: readonly SourceName[] };

export const gridDeps: {
  /** actions.ts. It never rejects: false when it was not done, after telling the user why. */
  runAction: (project: PProject, action: Action, origin: ActionOrigin) => Promise<boolean>;
} = {
  runAction: () => Promise.resolve(false),
};

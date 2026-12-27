// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview's grid takes from the rest of the page, filled in once when the page starts (grid-island.ts): the
// project page draws the grid, so the grid cannot import what opens the project page's tabs without closing a cycle.
import type { ComponentType } from 'react';
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { GraphCommit } from '../../../../shared/src/overview/sources-git';
import type { Action } from '../../../../shared/src/overview/types';
import type { PProject } from '../projects/types';
import type { ActionFrom } from './bodies/parts';

/** What was pressed, and the sources of its widget: they are read again when what it shows is no longer there. */
export type ActionOrigin = ActionFrom & { sources: readonly SourceName[] };

/** Of a row, and of a lane beside it, in pixels. */
export interface LineSize {
  rowHeight: number;
  laneWidth: number;
}

export const gridDeps: {
  /** actions.ts. It never rejects: false when it was not done, after telling the user why. */
  runAction: (project: PProject, action: Action, origin: ActionOrigin) => Promise<boolean>;
  /** graph-lines.ts: the lines of the History's graph beside these commits, as an SVG. */
  graphLines: (projectId: string, commits: readonly GraphCommit[], size: LineSize) => string;
  /** The colours and the style the user gave them. It never rejects. */
  readGraphStyle: (projectId: string) => Promise<void>;
  /** The project page's cards of the tracks (project-page/TrackCard.tsx). */
  TrackCards: ComponentType<{ project: PProject }>;
  /** Asks for the name of a new track, and adds it. */
  newTrack: (project: PProject) => void;
  /** added-files.ts: copies these files into the project's added-files/. It never rejects: the user is told what could not be added. */
  addFiles: (project: PProject, paths: readonly string[]) => Promise<void>;
} = {
  runAction: () => Promise.resolve(false),
  graphLines: () => '',
  readGraphStyle: () => Promise.resolve(),
  TrackCards: () => null,
  newTrack: () => {},
  addFiles: () => Promise.resolve(),
};

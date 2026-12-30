// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the terminal manager calls of the shell and the views above it: they import the terminal manager, so their
// modules are given here by app/wire/terminal.ts.
import { seam } from '../state/seam';
import type * as Core from '../app/shell/core';
import type * as OpenSession from '../app/shell/open-session';
import type * as Running from '../app/shell/running';
import type * as Grid from '../views/grid/grid-view';
import type * as Plans from '../views/plans/controller';
import type * as Routing from '../views/project-page/routing';
import type * as TaskRunner from '../views/task-runner/task-runner';
import type * as Tiles from '../views/tiles/tile-view';

export interface TerminalHost {
  core: typeof Core;
  openSession: typeof OpenSession;
  running: typeof Running;
  grid: typeof Grid;
  plans: typeof Plans;
  routing: typeof Routing;
  taskRunner: typeof TaskRunner;
  tiles: typeof Tiles;
}

export const [terminalHost, setTerminalHost] = seam<TerminalHost>('the host of the terminals');

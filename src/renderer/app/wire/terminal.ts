// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the terminals are given of the shell and the views above them, which import them.
import { setReplayHooks } from '../../terminal/replay-hooks';
import { setTerminalHost } from '../../terminal/terminal-host';
import * as grid from '../../views/grid/grid-view';
import * as plans from '../../views/plans/controller';
import * as routing from '../../views/project-page/routing';
import * as sessionWindow from '../../views/session-window/session-window';
import * as taskRunner from '../../views/task-runner/task-runner';
import * as tiles from '../../views/tiles/tile-view';
import * as core from '../shell/core';
import * as openSession from '../shell/open-session';
import * as running from '../shell/running';

export function wireTerminal(): void {
  setTerminalHost({ core, openSession, running, grid, plans, routing, taskRunner, tiles });
  setReplayHooks(sessionWindow);
}

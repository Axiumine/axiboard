// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents' page and the starts of an agent are given of the page around them.
import * as sessionLaunch from '../../views/dialogs/session-launch';
import { setPageAround } from '../../views/agent-profiles/page-around';
import * as settingsCommands from '../../views/palette/settings-commands';
import * as plans from '../../views/plans/controller';
import * as squadDialog from '../../views/schedules/squad-dialog';
import * as openSession from '../shell/open-session';

export function wireAgents(): void {
  setPageAround({ openSession, sessionLaunch, settingsCommands, plans, squadDialog });
}

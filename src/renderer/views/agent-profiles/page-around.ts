// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents' page and the starts of an agent call of the page around them, which imports them (the shell, the launch
// dialogs, the Settings): given by app/wire/agents.ts.
import type * as OpenSession from '../../app/shell/open-session';
import { seam } from '../../state/seam';
import type * as SessionLaunch from '../dialogs/session-launch';
import type * as SettingsCommands from '../palette/settings-commands';
import type * as Plans from '../plans/controller';
import type * as SquadDialog from '../schedules/squad-dialog';

export interface PageAround {
  openSession: Pick<typeof OpenSession, 'launchNewSession'>;
  sessionLaunch: Pick<typeof SessionLaunch, 'resolveDefaultSessionOptions'>;
  settingsCommands: Pick<typeof SettingsCommands, 'openSettingsPage'>;
  plans: Pick<typeof Plans, 'hideAllViewers'>;
  squadDialog: Pick<typeof SquadDialog, 'showSquadDialog'>;
}

export const [pageAround, setPageAround] = seam<PageAround>("the page around the agents' page");

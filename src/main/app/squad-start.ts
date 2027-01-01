// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New squad…" in a project's menu (squad-dialog.js) starts a ready-made
// squad's sessions (squad-launch.js) with the app's launcher, places, settings
// and database. Moved from main.js unchanged; register() is called where
// main.js registered the handler, and main.js's state is read through `get`
// when a page asks.

import crypto from 'node:crypto';
import { fieldOf } from '../../common/unknown-values';
import { leadPlan } from '../agents/squads/launch';
import type { AgentProfiles } from '../agents/service';
import { bindRemoteSquads } from '../remote-squad';
import type { SquadRequest } from '../squad-launch';

interface Log {
  error(...args: unknown[]): void;
}

export interface SquadStartDeps {
  startSquad(
    request: unknown,
    deps: {
      launcher: unknown;
      resolvePlace: unknown;
      settingsFor: unknown;
      newId(): string;
      db: unknown;
      agentSquad?: unknown;
    },
  ): Promise<unknown>;
  agents: Pick<AgentProfiles, 'squads'>;
  sessionLauncher: unknown;
  projects: { resolveScheduleContext: unknown };
  effectiveSettings: unknown;
  dbModule: unknown;
  log: Log;
}

export function register(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, get: () => SquadStartDeps): void {
  bindRemoteSquads(() => get().agents.squads);
  // "New squad…" in a project's menu (src/renderer/views/schedules/squad-dialog.tsx): a ready-made squad's sessions (squad-launch.js).
  ipcMain.handle('start-squad', (_event: unknown, request: unknown) => {
    const deps = get();
    const { sessionLauncher, projects, effectiveSettings, dbModule, log, agents } = deps;
    return deps
      .startSquad(request, {
        launcher: sessionLauncher,
        resolvePlace: projects.resolveScheduleContext,
        settingsFor: effectiveSettings,
        newId: () => crypto.randomUUID(),
        db: dbModule,
        agentSquad: (asked: SquadRequest) => leadPlan(agents.squads, asked),
      })
      .catch((err: unknown) => {
        log.error('[squads] could not start a squad', err);
        return { error: fieldOf(err, 'message') };
      });
  });
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A scheduled task that comes due. In the desktop app the page hears 'schedule-due' and starts the session; a server has no
// page, so it starts here. Nobody is there to answer Claude about the attached folders: the trust they were given when they
// were attached is recorded again, as for the desktop app's own due tasks. No new trust is ever given.
import type { AddSink, LocalClientParts } from './desktop.cjs';

interface Due {
  error?: string;
  schedule?: { id: string; name: string };
}

const isDue = (value: unknown): value is Due => typeof value === 'object' && value !== null;

export interface ScheduleStartDeps {
  addSink: AddSink;
  launcher: LocalClientParts['launcher'];
  log: { warn: (...data: unknown[]) => void; error: (...data: unknown[]) => void };
}

export function startDueSchedules({ addSink, launcher, log }: ScheduleStartDeps): void {
  addSink((channel, args) => {
    if (channel !== 'schedule-due') return;
    const [due] = args;
    if (!isDue(due) || !due.schedule || due.error !== undefined) return;
    const { id, name } = due.schedule;
    launcher.runSchedule(id, { renewTrust: true }).then(
      ({ error }) => {
        if (error !== undefined) log.warn(`[schedule] ${name}: ${error}`);
      },
      (err: unknown) => {
        log.error(`[schedule] ${name} did not start`, err);
      },
    );
  });
}

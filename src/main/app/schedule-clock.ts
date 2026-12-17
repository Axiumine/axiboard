// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled task ticker. Main owns the clock: a renderer timer is throttled
// while the window is hidden, and a schedule has to fire at the minute it names.
// Each fire is one 'schedule-due' event; the renderer launches the session,
// because the terminal lives there, and the run is recorded then
// (projects.recordScheduleRun), not when the event goes out. A schedule whose
// last session is still working is skipped by projects.dueSchedules.
// "Still working" is the CLI being busy, not the PTY being open: an
// interactive session sits at its prompt until someone closes it, and that
// must not stop the next run.
//
// The event goes to the main window's page, the only one that launches. While
// that page is not there, or not loaded, a launch is kept (once for each
// schedule, however many times it comes due meanwhile) and goes out as soon as
// the page is loaded, so a minute that passes with the window closed (macOS
// keeps the app in the dock) or still loading is not lost.

import { attempt } from './steps';

export type ScheduleLaunch = { error: string } | { error?: undefined; schedule: { name: string } };

type IsBusy = (sessionId: string) => boolean;

export interface ScheduleClockDeps {
  projects: {
    dueSchedules(now: Date, isBusy: IsBusy): string[];
    missedSchedules(now: Date, isBusy: IsBusy): string[];
    resolveScheduleLaunch(id: string): ScheduleLaunch;
  };
  isBusy: IsBusy;
  emit: (channel: string, launch: ScheduleLaunch) => void;
  /** Whether the main window is there. */
  windowReady: () => boolean;
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
}

const CATCH_UP_DELAY_MS = 20 * 1000;

class ScheduleClock {
  private readonly deps: ScheduleClockDeps;
  /** The schedules due while the page was not there, with why each one came due. */
  private readonly kept = new Map<string, string>();
  private loaded = false;

  constructor(deps: ScheduleClockDeps) {
    this.deps = deps;
  }

  private launch(id: string, reason: string): void {
    const { projects, log, emit } = this.deps;
    const found = projects.resolveScheduleLaunch(id);
    if (found.error !== undefined) {
      log.warn(`[schedule] ${id}: ${found.error}`);
      return;
    }
    log.info(`[schedule] ${reason}: ${found.schedule.name}`);
    emit('schedule-due', found);
  }

  /** Launches what is kept, with `ids` (due now), once the page is there; until then they wait. */
  private fire(ids: string[], reason: string): void {
    const { log, windowReady } = this.deps;
    const { kept } = this;
    const waiting = kept.size;
    for (const id of ids) if (!kept.has(id)) kept.set(id, reason);
    if (!kept.size) return;
    if (!this.loaded || !windowReady()) {
      if (kept.size > waiting) log.info(`[schedule] ${kept.size} launch(es) wait for the main window to be loaded`);
      return;
    }
    const now = [...kept];
    kept.clear();
    for (const [id, why] of now) attempt(log, 'schedule', `launching ${id}`, () => { this.launch(id, why); });
  }

  private run(what: string, reason: string, find: () => string[]): void {
    try { this.fire(find(), reason); } catch (err) {
      this.deps.log.error(`[schedule] ${what} failed`, err);
    }
  }

  /** The main window's page has loaded: what was kept goes now. */
  readonly pageLoaded = (): void => {
    this.loaded = true;
    this.run('launching what was kept', 'kept', () => []);
  };

  /** The page is loading again, or its process is gone: nothing goes to it until it has loaded. */
  readonly pageLeft = (): void => {
    this.loaded = false;
  };

  readonly start = (): void => {
    const { projects, isBusy } = this.deps;
    const tick = () => this.run('tick', 'due', () => projects.dueSchedules(new Date(), isBusy));
    // Align to the minute so a 9:00 schedule fires at 9:00:00, not 9:00:37.
    setTimeout(() => { tick(); setInterval(tick, 60 * 1000); }, (60 - new Date().getSeconds()) * 1000);
    // Catch-up runs, for schedules that asked for it, once the renderer has had
    // time to load. Missed while the app was closed means missed since the last
    // run (projects.missedSchedules).
    setTimeout(() => this.run('catch-up', 'catch-up', () => projects.missedSchedules(new Date(), isBusy)), CATCH_UP_DELAY_MS);
  };
}

export function createScheduleClock(deps: ScheduleClockDeps): Pick<ScheduleClock, 'start' | 'pageLoaded' | 'pageLeft'> {
  return new ScheduleClock(deps);
}

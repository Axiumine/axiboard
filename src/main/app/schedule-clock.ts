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
//
// A task with a condition is checked first (schedules/watch.ts), and goes only
// when the check finds news; the others go at once.

import { attempt } from './steps';

type Timing = 'every' | 'runAt' | 'cron' | 'atHour' | 'atMinute' | 'weekday' | 'lastRunAt';
type Found = { error?: undefined; schedule: { name: string; condition?: object | null } & Partial<Record<Timing, unknown>> };
export type ScheduleLaunch = { error: string } | Found;

type IsBusy = (sessionId: string) => boolean;

export interface ScheduleClockDeps {
  projects: {
    dueSchedules(now: Date, isBusy: IsBusy): string[];
    missedSchedules(now: Date, isBusy: IsBusy): string[];
    resolveScheduleLaunch(id: string): ScheduleLaunch;
  };
  isBusy: IsBusy;
  /** The checks of the conditions: what a task would start for, and that it did. */
  watch: {
    check(id: string): Promise<string | null>;
    started(id: string, news: string): void;
  };
  /** Why a task is not to start now, or null. */
  pausedReason: (id: string) => string | null;
  /**
   * The quota reserve and the agent's limit: why this start must wait, or null; null at once when neither is set.
   * `isRetry`: it waited already, and is asked about again.
   */
  held?: (id: string, isRetry: boolean) => Promise<string | null> | null;
  emit: (channel: string, launch: ScheduleLaunch) => void;
  /** Whether the main window is there. */
  windowReady: () => boolean;
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
}

const CATCH_UP_DELAY_MS = 20 * 1000;

/** A start that was held and has no other time of its own: why it came due, and the task's timing then. */
interface Waiting {
  reason: string;
  timing: string;
  why: string;
}

/** Changes when the task has run or was given another time. */
const timingOf = ({ schedule }: Found): string => JSON.stringify([schedule.every, schedule.runAt, schedule.cron, schedule.atHour, schedule.atMinute, schedule.weekday, schedule.lastRunAt]);

class ScheduleClock {
  private readonly deps: ScheduleClockDeps;
  /** The schedules due while the page was not there, with why each one came due. */
  private readonly kept = new Map<string, string>();
  private loaded = false;
  /** The held starts of one-shots and catch-ups, tried again at each tick: nothing else would start them. */
  private readonly waiting = new Map<string, Waiting>();
  /** The schedules asked about and not yet answered: a second ask would start them twice. */
  private readonly asking = new Set<string>();
  /** The schedules whose condition is being checked. */
  private readonly checking = new Set<string>();

  constructor(deps: ScheduleClockDeps) {
    this.deps = deps;
  }

  private resolve(id: string): Found | null {
    const found = this.deps.projects.resolveScheduleLaunch(id);
    if (found.error === undefined) return found;
    this.deps.log.warn(`[schedule] ${id}: ${found.error}`);
    return null;
  }

  private send(found: Found, reason: string): void {
    this.deps.log.info(`[schedule] ${reason}: ${found.schedule.name}`);
    this.deps.emit('schedule-due', found);
  }

  private launch(id: string, reason: string, isRetry = false): void {
    if (this.asking.has(id)) return;
    const found = this.resolve(id);
    if (!found) return;
    const asked = this.deps.held?.(id, isRetry);
    if (!asked) {
      this.waiting.delete(id);
      this.go(id, reason, found);
      return;
    }
    this.asking.add(id);
    void asked
      .then((why) => {
        if (why) this.hold(id, { reason, timing: timingOf(found), why }, found);
        else this.goAsked(id, reason, timingOf(found));
      })
      .catch((err: unknown) => {
        this.deps.log.error(`[schedule] launching ${id} failed`, err);
      })
      .finally(() => {
        this.asking.delete(id);
      });
  }

  /** The ask takes a while: the task may have been paused, changed or deleted meanwhile. */
  private goAsked(id: string, reason: string, timing: string): void {
    this.waiting.delete(id);
    const found = this.deps.pausedReason(id) ? null : this.resolve(id);
    if (found && timingOf(found) === timing) this.go(id, reason, found);
  }

  private hold(id: string, held: Waiting, found: Found): void {
    const said = this.waiting.get(id)?.why;
    if (held.why !== said) this.deps.log.info(`[schedule] ${held.reason}, not started: ${found.schedule.name}: ${held.why}`);
    if (held.reason === 'catch-up' || found.schedule.every === 'once') this.waiting.set(id, held);
  }

  /** What waits is asked about again, unless the task was paused, deleted, run or moved meanwhile. */
  private retry(due: ReadonlySet<string>): void {
    for (const [id, { reason, timing }] of this.waiting) {
      // Due now in its own right: that launch is the one that goes.
      if (due.has(id)) continue;
      const found = this.deps.pausedReason(id) ? null : this.resolve(id);
      if (!found || timingOf(found) !== timing) this.waiting.delete(id);
      else if (this.loaded && this.deps.windowReady()) attempt(this.deps.log, 'schedule', `launching ${id}`, () => this.launch(id, reason, true));
    }
  }

  private go(id: string, reason: string, found: Found): void {
    if (found.schedule.condition) this.checkFirst(id, reason);
    // The page may have gone while the usage was read.
    else if (!this.loaded || !this.deps.windowReady()) this.kept.set(id, reason);
    else this.send(found, reason);
  }

  private checkFirst(id: string, reason: string): void {
    const { watch, pausedReason, log } = this.deps;
    if (this.checking.has(id) || pausedReason(id)) return;
    this.checking.add(id);
    void watch
      .check(id)
      .then((news) => {
        if (news) this.startChecked(id, reason, news);
      })
      .catch((err: unknown) => {
        log.error(`[schedule] checking ${id} failed`, err);
      })
      .finally(() => {
        this.checking.delete(id);
      });
  }

  /** A check takes a while: the task, its pause and the page are asked about again. */
  private startChecked(id: string, reason: string, news: string): void {
    const { watch, pausedReason, windowReady } = this.deps;
    if (pausedReason(id)) return;
    // Nothing was kept of the news: it is checked again when the page is there.
    if (!this.loaded || !windowReady()) {
      this.kept.set(id, reason);
      return;
    }
    const found = this.resolve(id);
    if (!found) return;
    this.send(found, reason);
    watch.started(id, news);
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
    for (const [id, why] of now)
      attempt(log, 'schedule', `launching ${id}`, () => {
        this.launch(id, why);
      });
  }

  private run(what: string, reason: string, find: () => string[]): void {
    try {
      this.fire(find(), reason);
    } catch (err) {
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
    const tick = () => {
      this.run('tick', 'due', () => {
        const due = projects.dueSchedules(new Date(), isBusy);
        attempt(this.deps.log, 'schedule', 'trying the held starts again', () => this.retry(new Set(due)));
        return due;
      });
    };
    // Align to the minute so a 9:00 schedule fires at 9:00:00, not 9:00:37.
    setTimeout(
      () => {
        tick();
        setInterval(tick, 60 * 1000);
      },
      (60 - new Date().getSeconds()) * 1000,
    );
    // Catch-up runs, for schedules that asked for it, once the renderer has had
    // time to load. Missed while the app was closed means missed since the last
    // run (projects.missedSchedules).
    setTimeout(() => this.run('catch-up', 'catch-up', () => projects.missedSchedules(new Date(), isBusy)), CATCH_UP_DELAY_MS);
  };
}

export function createScheduleClock(deps: ScheduleClockDeps): Pick<ScheduleClock, 'start' | 'pageLoaded' | 'pageLeft'> {
  return new ScheduleClock(deps);
}

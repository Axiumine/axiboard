// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks of the conditions, and the starting state they compare with. After a
// run the state is empty until that run's own work is over: then it is read, so
// what the run did is never news, and what others do later always is. Reads and
// writes of one task go one after the other.
import type { ScheduleCheckAnswer } from '../../common/ipc/p3-answers';
import type { CheckRow, createCheckStore } from './check-store';
import { dayOf, freshHeads, MAX_STARTS_PER_DAY, mergeState, newsOf } from './condition';
import type { Condition, FolderState, State } from './condition';

/** How long a session stays idle before its turn counts as over: a permission or a question often comes a few seconds late. */
const SETTLE_MS = 10_000;

/** What a session does now. */
interface SessionNow {
  /** It works, or its background agents do. */
  busy: boolean;
  /** It waits for the user. */
  asking: boolean;
  /** It has been heard working since it started here. */
  worked: boolean;
  exited: boolean;
}

/** Where a task looks: the folder it runs in, and every folder whose repository counts. */
interface Place {
  cwd: string;
  folders: string[];
}

/** What the signals hold now; `failures` says why one could not be read. */
interface Reading {
  state: State;
  failures: string[];
}

interface WatchDeps {
  store: ReturnType<typeof createCheckStore>;
  /** null when the session is not alive here. */
  session: (sessionId: string) => SessionNow | null;
  placeOf: (scheduleId: string) => Place | null;
  lastSession: (scheduleId: string) => string | null;
  /** Settings › Features › Conditions is off. */
  off: () => boolean;
  read: (condition: Condition, place: Place) => Promise<Reading>;
  /** Whether one of `fresh` is a commit that no `known` head reaches; null when git cannot say. */
  unseen: (dir: string, fresh: string[], known: string[]) => Promise<boolean | null>;
  now: () => Date;
  /** The tasks changed: the pages read them again. */
  notify: () => void;
  log: { error: (...args: unknown[]) => void };
}

const resting = (session: SessionNow | null): boolean => !!session && !session.exited && !session.busy && !session.asking;

/** Why nothing is new, for the menu of the task. */
function quietText({ state }: Pick<CheckRow, 'state'>, failures: string[]): string {
  if (failures.length) return `could not check: ${failures.join(', ')}`;
  return state ? 'nothing new' : 'first look, nothing to compare yet';
}

/** What "Test check" answers: whether the task would start now, and why. */
type TestAnswer = Required<Pick<ScheduleCheckAnswer, 'starts' | 'lines'>>;

const no = (why: string): TestAnswer => ({ starts: false, lines: [`Would not start: ${why}`] });

/** One job at a time for each task; the same job asked for again before it began is one job. */
class Queues {
  readonly #last = new Map<string, Promise<unknown>>();
  readonly #waiting = new Set<string>();
  readonly #log: WatchDeps['log'];

  constructor(log: WatchDeps['log']) {
    this.#log = log;
  }

  add<T>(id: string, kind: string, job: () => Promise<T>): Promise<T | null> {
    const name = `${kind} of ${id}`;
    const done = (this.#last.get(id) ?? Promise.resolve())
      .then(() => {
        this.#waiting.delete(name);
        return job();
      })
      .catch((err: unknown) => {
        this.#log.error(`[schedule] ${name} failed`, err);
        return null;
      });
    this.#waiting.add(name);
    this.#last.set(id, done);
    return done;
  }

  has(id: string, kind: string): boolean {
    return this.#waiting.has(`${kind} of ${id}`);
  }
}

/** The sessions that stopped working and are not yet taken as finished: the wait, then the read. */
class Ending {
  readonly #timers = new Map<string, ReturnType<typeof setTimeout> | null>();

  has(sessionId: string): boolean {
    return this.#timers.has(sessionId);
  }

  start(sessionId: string, over: () => void): void {
    this.stop(sessionId);
    const timer = setTimeout(over, SETTLE_MS);
    timer.unref();
    this.#timers.set(sessionId, timer);
  }

  /** The wait is over and its read begins: it is still ending. */
  reading(sessionId: string): void {
    this.#timers.set(sessionId, null);
  }

  /** Whether the read of that wait is still wanted: no turn began since. */
  isReading(sessionId: string): boolean {
    return this.#timers.get(sessionId) === null;
  }

  /** The read is done. A wait that began meanwhile is another turn's, and stays. */
  read(sessionId: string): void {
    if (this.isReading(sessionId)) this.#timers.delete(sessionId);
  }

  stop(sessionId: string): void {
    clearTimeout(this.#timers.get(sessionId) ?? undefined);
    this.#timers.delete(sessionId);
  }
}

class Watch {
  readonly #deps: WatchDeps;
  readonly #queues: Queues;
  readonly #ending = new Ending();

  constructor(deps: WatchDeps) {
    this.#deps = deps;
    this.#queues = new Queues(deps.log);
  }

  /** What a task would start for now, or null when it does not start. */
  check(scheduleId: string): Promise<string | null> {
    return this.#queues.add(scheduleId, 'check', () => this.#look(scheduleId));
  }

  /**
   * "Test check" of the task dialog: what a check of `condition` would say now.
   * Nothing is kept. An unsaved task, or a changed condition, has nothing to compare with yet.
   */
  async test(place: Place, condition: Condition, scheduleId: string | null): Promise<TestAnswer> {
    const same = this.#sameRow(scheduleId, condition);
    const held = same ? this.#holding(same) : null;
    if (held) return no(held);
    const state = same?.state ?? null;
    const { news, failures } = await this.#compare(state, await this.#deps.read(condition, place));
    if (!news.length) return no(quietText({ state }, failures));
    const unread = failures.length ? [`Could not check: ${failures.join(', ')}`] : [];
    return { starts: true, lines: [`Would start now: ${news.join(', ')}`, ...unread] };
  }

  /** A start for `news` went out: it counts for the day. */
  started(scheduleId: string, news: string): void {
    this.#deps.store.count(scheduleId, dayOf(this.#deps.now()));
    this.#say(scheduleId, `started: ${news}`);
  }

  /** A new or changed condition: a run still alive is waited for, and a first look is taken. */
  saved(scheduleId: string): void {
    const { off, lastSession, session, store } = this.#deps;
    if (off()) return;
    const last = lastSession(scheduleId);
    const now = last ? session(last) : null;
    if (last && now && !now.exited) store.wait(scheduleId, last);
    if (!this.#queues.has(scheduleId, 'first look')) void this.#queues.add(scheduleId, 'first look', () => this.#firstLook(scheduleId));
  }

  /** Every event of the app comes through here (broadcast.ts). */
  sessionEvent(channel: string, args: unknown[]): void {
    const [id, value] = args;
    if (typeof id !== 'string') return;
    const isWork = channel === 'cli-busy-state' || channel === 'cli-subagent-state';
    if (isWork && value) this.#ending.stop(id);
    else if (isWork) this.#stopped(id);
    else if (channel === 'session-awaiting') this.#awaits(id, !!value);
    else if (channel === 'process-exited') this.#exited(id);
    else if (channel === 'session-forked' || channel === 'session-detected') this.#renamed(id, String(value));
  }

  /** One that does not wait for anything else any more has ended its run, unless another turn begins. */
  #awaits(sessionId: string, isAwaiting: boolean): void {
    if (!isAwaiting) this.#stopped(sessionId);
  }

  #stopped(sessionId: string): void {
    if (!this.#deps.off() && this.#deps.store.awaitedBy(sessionId).length) {
      this.#ending.start(sessionId, () => {
        this.#settled(sessionId);
      });
    }
  }

  #settled(sessionId: string): void {
    const rest = (): boolean => resting(this.#deps.session(sessionId));
    if (!rest()) {
      this.#ending.stop(sessionId);
      return;
    }
    this.#ending.reading(sessionId);
    const over = (): boolean => this.#ending.isReading(sessionId) && rest();
    const takes = this.#deps.store.awaitedBy(sessionId).map((id) => this.#queues.add(id, `end of ${sessionId}`, () => this.#retake(id, sessionId, over)));
    void Promise.all(takes).then(() => {
      this.#ending.read(sessionId);
    });
  }

  /** A session that closed in the middle of its run is read as at its end; one at rest says nothing new about it. */
  #exited(sessionId: string): void {
    const now = this.#deps.session(sessionId);
    const read = !this.#deps.off() && !!now && !now.asking && (now.busy || this.#ending.has(sessionId));
    this.#ending.stop(sessionId);
    for (const id of this.#deps.store.awaitedBy(sessionId)) {
      if (read) void this.#queues.add(id, `exit of ${sessionId}`, () => this.#retake(id, sessionId, () => true));
      else this.#deps.store.release(id, sessionId);
    }
  }

  #renamed(from: string, to: string): void {
    this.#deps.store.rekey(from, to);
    if (!this.#ending.has(from)) return;
    this.#ending.stop(from);
    this.#ending.start(to, () => {
      this.#settled(to);
    });
  }

  /** The end of a run: what there is now becomes the state, if the run is still over once it is read. */
  async #retake(scheduleId: string, sessionId: string, over: () => boolean): Promise<void> {
    const { store, placeOf, read, off } = this.#deps;
    const row = store.row(scheduleId);
    const place = placeOf(scheduleId);
    if (off() || !over() || row?.awaiting !== sessionId || !place) return;
    const { state } = await read(row.condition, place);
    if (over()) store.retake(scheduleId, state, { awaiting: sessionId, saved: row.saved });
  }

  /** Whether the run that is awaited is still at work, waits for the user, or has only just stopped. */
  #running({ awaiting }: CheckRow): boolean {
    const now = awaiting ? this.#deps.session(awaiting) : null;
    return !!awaiting && !!now && !now.exited && (now.busy || now.asking || this.#ending.has(awaiting));
  }

  /**
   * True while the run holds the task back. One at rest that did work is over
   * and its event was lost. One not heard working yet may still be starting:
   * it keeps its mark, so the end of its work is taken.
   */
  #held(scheduleId: string, row: CheckRow): boolean {
    if (this.#running(row)) return true;
    const { awaiting } = row;
    const now = awaiting ? this.#deps.session(awaiting) : null;
    if (awaiting && now?.worked && !now.exited) this.#deps.store.release(scheduleId, awaiting);
    return false;
  }

  /** Whether the task has had its automatic starts of today. */
  #spent({ runDay, runCount }: CheckRow): boolean {
    return runDay === dayOf(this.#deps.now()) && runCount >= MAX_STARTS_PER_DAY;
  }

  /** The row of a saved task, only while its condition is this one. */
  #sameRow(scheduleId: string | null, condition: Condition): CheckRow | null {
    const row = scheduleId ? this.#deps.store.row(scheduleId) : null;
    return row?.saved === JSON.stringify(condition) ? row : null;
  }

  /** Why a check of this row would not even read, or null. */
  #holding(row: CheckRow): string | null {
    if (this.#spent(row)) return `daily limit of ${MAX_STARTS_PER_DAY} starts reached`;
    return this.#running(row) ? 'the last run has not finished' : null;
  }

  /** The row of a task that may be read now; says why when it may not. */
  #readable(scheduleId: string): CheckRow | null {
    const { store, off } = this.#deps;
    const row = off() ? null : store.row(scheduleId);
    if (!row) return null;
    if (this.#spent(row)) {
      this.#skip(scheduleId, `daily limit of ${MAX_STARTS_PER_DAY} starts reached`, true);
    } else if (this.#held(scheduleId, row)) {
      this.#skip(scheduleId, 'the last run has not finished');
    } else return store.row(scheduleId);
    return null;
  }

  async #look(scheduleId: string): Promise<string | null> {
    const before = this.#readable(scheduleId);
    const place = before && this.#deps.placeOf(scheduleId);
    if (!before || !place) return null;
    const reading = await this.#deps.read(before.condition, place);
    // Read again: a "Run now" or an edit may have come while the signals were read.
    const row = this.#readable(scheduleId);
    if (row?.saved !== before.saved) return null;
    const { news, failures, state } = await this.#compare(row.state, reading);
    if (this.#deps.store.row(scheduleId)?.version !== row.version) return null;
    // With news nothing is kept: a start that fails does not lose it.
    if (news.length) return news.join(', ');
    this.#deps.store.keep(scheduleId, mergeState(row.state, state));
    this.#skip(scheduleId, quietText(row, failures), failures.length > 0);
    return null;
  }

  async #compare(saved: State | null, reading: Reading): Promise<Reading & { news: string[] }> {
    const state = { ...reading.state };
    const failures = [...reading.failures];
    let commits = false;
    for (const [dir, now] of Object.entries(reading.state)) {
      const { fresh, known } = freshHeads(saved?.[dir] ?? {}, now);
      const unseen = fresh.length ? await this.#deps.unseen(dir, fresh, known) : false;
      if (unseen) commits = true;
      if (unseen !== null) continue;
      // Heads that could not be compared are not kept, so they are looked at again.
      const others: FolderState = { ...now };
      delete others.local;
      delete others.remote;
      state[dir] = others;
      failures.push('Git could not read the repository');
    }
    return { news: saved ? newsOf(saved, state, commits) : [], state, failures };
  }

  async #firstLook(scheduleId: string): Promise<void> {
    const { store, off, placeOf, read } = this.#deps;
    const before = off() ? null : store.row(scheduleId);
    const place = before && placeOf(scheduleId);
    if (!before || !place || this.#running(before)) return;
    const { state, failures } = await read(before.condition, place);
    const row = store.row(scheduleId);
    if (row?.version !== before.version || this.#running(row)) return;
    store.keep(scheduleId, mergeState(row.state, state));
    this.#say(scheduleId, quietText({ ...row, state: null }, failures));
  }

  /** A check that did not start the task: it is kept in the list of those, and said. */
  #skip(scheduleId: string, text: string, held = false): void {
    this.#deps.store.skip(scheduleId, this.#deps.now().toISOString(), text, held);
    this.#say(scheduleId, text);
  }

  #say(scheduleId: string, text: string): void {
    const { store, now, notify } = this.#deps;
    store.note(scheduleId, now().toISOString(), text);
    notify();
  }
}

function createWatch(deps: WatchDeps): Watch {
  return new Watch(deps);
}

export { createWatch, SETTLE_MS };
export type { Place, Reading, SessionNow, TestAnswer, Watch, WatchDeps };

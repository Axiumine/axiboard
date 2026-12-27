// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files looked up off the main thread, a few at a time, for the lists that
// name many of them (the Files tab, the drafts). A path on a drive that is
// gone never answers, and the call made for it holds one of the four threads
// Node has for file work until the system gives up. So the lookups hold at
// most three of them, two for one drive or folder; one that is past its time
// is answered as unreachable, is not asked again while it still holds its
// thread, and what waits for a thread that will not be free is answered so
// too, at once, and can be told when one is (`later`). A file the user opens
// (`statAsked`) has longer, and one thread more than those limits: it is
// turned away only when its own lookup does not answer, or no thread is left.

import fs from 'fs';
import path from 'path';
import { emit } from './broadcast';
import { codeOf, fieldsOf } from '../common/unknown-values';

const AT_ONCE = 3;
const PER_PLACE = 2;
const TIMEOUT_MS = 5000;
/** A file the user opens: a permission asked and answered late, a drive that wakes. */
const ASKED_TIMEOUT_MS = 30000;

interface Held {
  busy: number;
  hung: number;
}
interface Job {
  place: string;
  timeoutMs: number;
  /** The threads it may take beyond the limits: one for a file the user opens. */
  spare: number;
  work(): Promise<unknown>;
  resolve(value: unknown): void;
  reject(err: unknown): void;
  /** Over for good: its thread is free again, or it never took one. */
  done(): void;
}
interface FileLookupOptions {
  atOnce?: number;
  perPlace?: number;
  timeoutMs?: number;
  askedTimeoutMs?: number;
}
interface RunOptions {
  key?: string;
  timeoutMs?: number;
  spare?: number;
}
/** How a lookup failed; `later` on one refused without being tried: calls `then` once it can be. */
type Refusal = NodeJS.ErrnoException & { later?: (then: () => void) => void };

const unreachable = (): Error => Object.assign(new Error('The file cannot be reached'), { code: 'ETIMEDOUT' });

/** What the system says when it does answer: there is no such file, or not for this user. */
const ANSWERS = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES', 'EPERM']);

/** A lookup refused without being tried: it can say when to try it again. */
const tellsLater = (err: unknown): err is Required<Pick<Refusal, 'later'>> => typeof fieldsOf(err).later === 'function';

/** What a failed lookup says of its file: that it cannot be reached now, unless the system answered. */
function missed(err: unknown, again?: () => void): { unreachable?: true } {
  if (again && tellsLater(err)) err.later(again);
  return ANSWERS.has(String(codeOf(err))) ? {} : { unreachable: true };
}

/** The Files tab is told to read its lists again. */
const listsChanged = (): void => emit('opened-files-changed');

/** A share, a drive letter, or a folder where drives and shares are mounted, at the start of a path. */
const MOUNTS = [/^\\\\[^\\]+\\[^\\]+/, /^[A-Za-z]:/, /^\/(?:Volumes|mnt|net)\/[^/]+/, /^\/(?:run\/)?media\/[^/]+\/[^/]+/];

/** The drive or mounted folder a path is on, as far as its name tells; else the folder it is in. */
function placeOf(filePath: string): string {
  for (const mount of MOUNTS) {
    const found = mount.exec(filePath);
    if (found) return found[0];
  }
  return path.dirname(filePath);
}

/** Who holds the threads, and who waits for one. */
class Threads {
  private readonly places = new Map<string, Held>();
  private readonly all: Held = { busy: 0, hung: 0 };
  private waiting: Job[] = [];
  /** The places whose last lookup did not answer in time. */
  private readonly doubted = new Set<string>();
  /** Who is to be called once a thread can be had for one of these places. */
  private readonly asking = new Map<() => void, Set<string>>();
  private readonly atOnce: number;
  private readonly perPlace: number;

  constructor(atOnce: number, perPlace: number) {
    this.atOnce = atOnce;
    this.perPlace = perPlace;
  }

  /** Whether no thread will be free for this place until a path that does not answer does. */
  stuck(place: string, spare = 0): boolean {
    return this.all.hung >= this.atOnce + spare || this.at(place).hung >= this.perPlace + spare;
  }

  /** A lookup that waits its turn: what the user opens ahead of the lists'. */
  add(job: Job): void {
    const queue = (): void => {
      this.waiting.splice(job.spare ? this.waiting.filter((each) => each.spare).length : this.waiting.length, 0, job);
      this.pump();
    };
    // A place that did not answer last time takes the last thread only after the others asked with it.
    if (!job.spare && this.doubted.has(job.place) && this.all.busy >= this.atOnce - 1) queueMicrotask(queue);
    else queue();
  }

  /** Calls `then`, once, when a thread can be had for `place`. */
  whenFree(place: string, then: () => void): void {
    this.asking.set(then, (this.asking.get(then) ?? new Set()).add(place));
    this.tell();
  }

  private tell(): void {
    for (const [then, places] of this.asking) {
      if ([...places].every((place) => this.stuck(place))) continue;
      this.asking.delete(then);
      queueMicrotask(then);
    }
  }

  /** The failure of a lookup never started. */
  refusal(place: string): Refusal {
    return Object.assign(unreachable(), { later: (then: () => void) => this.whenFree(place, then) });
  }

  private at(place: string): Held {
    return this.places.get(place) ?? { busy: 0, hung: 0 };
  }

  private count(place: string, busy: number, hung: number): void {
    const held = this.at(place);
    for (const each of [held, this.all]) {
      each.busy += busy;
      each.hung += hung;
    }
    if (held.busy) this.places.set(place, held);
    else this.places.delete(place);
  }

  private giveUp(): void {
    const lost = this.waiting.filter((job) => this.stuck(job.place, job.spare));
    this.waiting = this.waiting.filter((job) => !lost.includes(job));
    for (const job of lost) {
      job.done();
      job.reject(this.refusal(job.place));
    }
  }

  private start(job: Job): void {
    let late = false;
    this.count(job.place, 1, 0);
    const timer = setTimeout(() => {
      late = true;
      this.doubted.add(job.place);
      this.count(job.place, 0, 1);
      job.reject(unreachable());
      this.giveUp();
    }, job.timeoutMs);
    const free = (): void => {
      clearTimeout(timer);
      if (!late) this.doubted.delete(job.place);
      this.count(job.place, -1, late ? -1 : 0);
      job.done();
      this.pump();
      this.tell();
    };
    // Inside an async function: a `work` that throws frees its thread too.
    void (async () => job.work())().then(
      (value) => {
        free();
        job.resolve(value);
      },
      (err: unknown) => {
        free();
        job.reject(err);
      },
    );
  }

  private pump(): void {
    for (;;) {
      const next = this.waiting.findIndex((job) => this.all.busy < this.atOnce + job.spare && this.at(job.place).busy < this.perPlace + job.spare);
      if (next < 0) return;
      for (const job of this.waiting.splice(next, 1)) this.start(job);
    }
  }
}

function createFileLookup({ atOnce = AT_ONCE, perPlace = PER_PLACE, timeoutMs = TIMEOUT_MS, askedTimeoutMs = ASKED_TIMEOUT_MS }: FileLookupOptions = {}) {
  const threads = new Threads(atOnce, perPlace);
  const asked = new Map<string, Promise<unknown>>();

  /**
   * `work` on `filePath` once a thread is free, rejected when it takes longer than its time. With a
   * `key`, the same question still being answered is not asked twice.
   */
  function run<T>(filePath: string, work: () => Promise<T>, options?: RunOptions): Promise<T>;
  function run(filePath: string, work: () => Promise<unknown>, { key, timeoutMs: limit = timeoutMs, spare = 0 }: RunOptions = {}): Promise<unknown> {
    const known = key === undefined ? undefined : asked.get(key);
    if (known) return known;
    const place = placeOf(filePath);
    if (threads.stuck(place, spare)) return Promise.reject(threads.refusal(place));
    // `done` is only ever called later, so the key is set before it can be forgotten.
    const answer = new Promise<unknown>((resolve, reject) => {
      const done = (): void => {
        if (key !== undefined) asked.delete(key);
      };
      threads.add({ place, timeoutMs: limit, spare, work, resolve, reject, done });
    });
    if (key !== undefined) asked.set(key, answer);
    return answer;
  }

  return {
    run,
    /** fs.promises.stat, as above. */
    stat: (filePath: string): Promise<fs.Stats> => run(filePath, () => fs.promises.stat(filePath), { key: filePath }),
    /** The same for a file the user opens: patient, and never the answer a list's lookup is waiting for. */
    statAsked: (filePath: string): Promise<fs.Stats> => run(filePath, () => fs.promises.stat(filePath), { timeoutMs: askedTimeoutMs, spare: 1 }),
  };
}

type FileLookup = ReturnType<typeof createFileLookup>;

/** The app's lookups: one set of threads for all of them. */
const fileLookup = createFileLookup();

/**
 * `look` of every path `paths` names, asked until it names none that has not
 * been, and then `answer`, made in that same moment: it is of the list as it is
 * then, with every path of it looked up, so one that took long never brings
 * back an older list. `look` must not reject.
 */
async function lookEach<T, R>(paths: () => readonly string[], look: (filePath: string) => Promise<T>, answer: (looked: Map<string, T>) => R): Promise<R> {
  const looked = new Map<string, T>();
  for (;;) {
    const fresh = [...new Set(paths())].filter((filePath) => !looked.has(filePath));
    if (!fresh.length) return answer(looked);
    await Promise.all(
      fresh.map(async (filePath) => {
        looked.set(filePath, await look(filePath));
      }),
    );
  }
}

/** Runs each job once the ones before it are over: what was asked first is done first. */
function inTurns() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const done = last.then(job);
    last = done.catch(() => null);
    return done;
  };
}

export { createFileLookup, fileLookup, missed, listsChanged, lookEach, inTurns, placeOf };
export type { FileLookup, FileLookupOptions };

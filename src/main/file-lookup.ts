// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files looked up off the main thread, a few at a time, for the lists that
// name many of them (the Files tab, the drafts). A path on a drive that is
// gone never answers, and the call made for it holds one of the four threads
// Node has for file work until the system gives up. So the lookups hold at
// most three of them, two for one drive or folder; one that is past its time
// is answered as unreachable, is not asked again while it still holds its
// thread, and what waits for a thread that will not be free is answered so
// too, at once.

import fs from 'fs';
import path from 'path';

const AT_ONCE = 3;
const PER_PLACE = 2;
const TIMEOUT_MS = 5000;

interface Held { busy: number; hung: number }
interface Job {
  place: string;
  timeoutMs: number;
  work(): Promise<unknown>;
  resolve(value: unknown): void;
  reject(err: unknown): void;
  /** Over for good: its thread is free again, or it never took one. */
  done(): void;
}
interface FileLookupOptions { atOnce?: number; perPlace?: number; timeoutMs?: number }
interface RunOptions { key?: string; timeoutMs?: number }

const unreachable = (): Error => Object.assign(new Error('The file cannot be reached'), { code: 'ETIMEDOUT' });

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
  private readonly atOnce: number;
  private readonly perPlace: number;

  constructor(atOnce: number, perPlace: number) {
    this.atOnce = atOnce;
    this.perPlace = perPlace;
  }

  /** Whether no thread will be free for this place until a path that does not answer does. */
  stuck(place: string): boolean {
    return this.all.hung >= this.atOnce || this.at(place).hung >= this.perPlace;
  }

  add(job: Job): void {
    this.waiting.push(job);
    this.pump();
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
    const lost = this.waiting.filter(job => this.stuck(job.place));
    this.waiting = this.waiting.filter(job => !this.stuck(job.place));
    for (const job of lost) {
      job.done();
      job.reject(unreachable());
    }
  }

  private start(job: Job): void {
    let late = false;
    this.count(job.place, 1, 0);
    const timer = setTimeout(() => {
      late = true;
      this.count(job.place, 0, 1);
      job.reject(unreachable());
      this.giveUp();
    }, job.timeoutMs);
    const free = (): void => {
      clearTimeout(timer);
      this.count(job.place, -1, late ? -1 : 0);
      job.done();
      this.pump();
    };
    // Inside an async function: a `work` that throws frees its thread too.
    void (async () => job.work())().then(
      (value) => { free(); job.resolve(value); },
      (err: unknown) => { free(); job.reject(err); },
    );
  }

  private pump(): void {
    while (this.all.busy < this.atOnce) {
      const next = this.waiting.findIndex(job => this.at(job.place).busy < this.perPlace);
      if (next < 0) return;
      for (const job of this.waiting.splice(next, 1)) this.start(job);
    }
  }
}

function createFileLookup({ atOnce = AT_ONCE, perPlace = PER_PLACE, timeoutMs = TIMEOUT_MS }: FileLookupOptions = {}) {
  const threads = new Threads(atOnce, perPlace);
  const asked = new Map<string, Promise<unknown>>();

  /**
   * `work` on `filePath` once a thread is free, rejected when it takes longer than its time. With a
   * `key`, the same question still being answered is not asked twice.
   */
  function run<T>(filePath: string, work: () => Promise<T>, { key, timeoutMs: limit = timeoutMs }: RunOptions = {}): Promise<T> {
    const known = key === undefined ? undefined : asked.get(key);
    if (known) return known as Promise<T>;
    const place = placeOf(filePath);
    if (threads.stuck(place)) return Promise.reject(unreachable());
    // `done` is only ever called later, so the key is set before it can be forgotten.
    const answer = new Promise<T>((resolve, reject) => {
      const done = (): void => { if (key !== undefined) asked.delete(key); };
      threads.add({ place, timeoutMs: limit, work, resolve, reject, done });
    });
    if (key !== undefined) asked.set(key, answer);
    return answer;
  }

  return {
    run,
    /** fs.promises.stat, as above. */
    stat: (filePath: string): Promise<fs.Stats> => run(filePath, () => fs.promises.stat(filePath), { key: filePath }),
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
    const fresh = [...new Set(paths())].filter(filePath => !looked.has(filePath));
    if (!fresh.length) return answer(looked);
    await Promise.all(fresh.map(async (filePath) => { looked.set(filePath, await look(filePath)); }));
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

export { createFileLookup, fileLookup, lookEach, inTurns, placeOf };
export type { FileLookup, FileLookupOptions };

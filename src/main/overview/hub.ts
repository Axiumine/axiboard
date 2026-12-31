// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hub of the Overview's sources: each source of a project is read once, for every widget, window and phone that
// shows it. The readers (readers/) say how; this file says when:
//
// - who asks for a source while it is being read waits for that read;
// - an answer of `heavy` and `network` holds a minute, or what its reader says; one of `now` is never kept. An error, or
//   a value with parts that failed, holds a minute at most, or to the end of GitHub's limit when that alone is why;
// - `force` reads again, but not within 5 seconds of the last read, whatever that one gave, unless an event made it old since;
//   the other windows and the phones that show the source are told, as they have the old answer. A read that began without it
//   may give what others kept for a minute: the forced one follows it;
// - an event of the reader marks its answers as old and tells the windows, which ask again for what they show. An event
//   heard during a read may be about what was read before it: the answer is given, and the next who asks reads again;
// - a reader with a `rest` is left alone that long after each read, but for `force`: its events are told when that time is over;
// - two `heavy` reads at most run at a time for a project, but those that wait for work done elsewhere. What the `network` ones
//   ask of a service goes a few at a time, for all the projects together: each question is a program;
// - a read that takes too long is an error, and gives its turn to the next: what it answers later is dropped;
// - a source that fails keeps the last value it gave, and says why it failed. What it gave of a repository goes when the user
//   chooses another remote for that: its rows are of the one before;
// - the first read of a source may take long for a part of it: its reader then gives what it has so far, which answers who
//   waits, and the windows are told when the rest is there;
// - the repositories a source reads are watched for 2 minutes after somebody asks for it. What changes in them then makes it
//   old, and is told; one nobody asked for in that time is read again when it is. After a read comes a rest, five times
//   as long as the read was, a minute at most: an agent at work changes a repository all the time.
import { EVERYWHERE } from '../../../shared/src/overview/everywhere';
import { HEAVY_AT_ONCE, READ_LIMIT_MS, type SourceAnswer } from '../../../shared/src/overview/sources';
import type { ChosenRemote } from '../../../shared/src/remote/dto-overview';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import { createAnnouncer, type Announcer } from './announcer';
import { projectsTouched } from './event-scope';
import type { GitHubLimit } from './github-limit';
import { checked, CHOSEN_REMOTE, retryIn, type Answered, type OverviewProject, type ReadTools, type SourceReader, type SourceReaders, type WatchedBy } from './reading';
import { withoutRepo } from './repo-parts';
import { createRepos, foldersOf, type ReposOf } from './repos';
import { startTimeLimit, type TimeLimit } from './time-limit';
import { createTurns, type InTurn } from './turns';

const KEPT_MS = 60_000;
const FORCE_MS = 5000;
/** How long a repository is watched for a source after somebody asked for it. */
const ASKED_MS = 2 * 60_000;
const REPO_CHANGED = 'git-graph-repo-changed';
/** From a read to when a change in a repository is told: the least, and the most. */
const REST_MS = 3000;
const LONG_REST_MS = 60_000;
/** The questions a service is asked at a time. Each has places of its own: one that does not answer leaves the other's free. */
const ASKED_AT_ONCE = 8;

type Answer = SourceAnswer<unknown>;

const NO_READER: Answer = { state: 'missing', text: 'Update Axiboard on the computer to see this.' };
const NO_PROJECT: Answer = { state: 'error', message: 'There is no such project.' };

export interface SourceHubDeps {
  readers: SourceReaders;
  /** Null for a project that is not there. */
  projectOf: (projectId: string) => OverviewProject | null;
  /** Calls the handler of a channel and gives its answer as it is. */
  ask: (channel: string, ...args: unknown[]) => unknown;
  emit: (channel: string, ...args: unknown[]) => void;
  now: () => number;
  sessions: {
    idsOf: (projectId: string) => Set<string>;
    /** Null for a session in no project, undefined for an id no session has. */
    ownerOf: (sessionId: string) => string | null | undefined;
  };
  /** The remotes the user chose for repositories of a project. */
  chosenRemotes: (projectId: string) => readonly ChosenRemote[];
  /** Watches a repository for that long at least, and says what changes in it with REPO_CHANGED. */
  watch: (by: WatchedBy, folder: string, ms: number) => Promise<unknown>;
  limit: GitHubLimit;
  warn: (message: string) => void;
}

export interface SourceHub {
  /** Never rejects: what goes wrong is in the answer. */
  read(projectId: string, source: string, opts?: { force?: boolean }): Promise<Answer>;
  /** Every event of the app comes here. */
  hear(channel: string, args: readonly unknown[]): void;
  /** Drops what is held of a project that is gone. */
  forget(projectId: string): void;
}

/** A source of a project. Its reads never overlap: one that must follow another waits in `next`. */
interface Entry {
  source: string;
  reader: SourceReader<unknown>;
  /** What the last read gave; none while the next one runs. */
  answer: Answer | null;
  readAt: number;
  /** How long that answer holds. */
  holds: number;
  last: { value: unknown; readAt: number } | null;
  /** How many events touched it, and how many had when the last read began. */
  heard: number;
  seen: number;
  /** The project's folders when the last read began. */
  folders: string;
  running: Promise<Answer> | null;
  /** What the running read answers with: all of it, or what its reader gives before the end. */
  soonest: Promise<Answer> | null;
  give: (soFar: Answer) => void;
  /** The running read has its turn, and what it reads is from now on. */
  hasBegun: boolean;
  next: Promise<Answer> | null;
  hasWarned: boolean;
  /** The user asked to read it again, and no read has begun since. */
  isForced: boolean;
  /** The last read that began is the one the user asked for. */
  wasForced: boolean;
  askedAt: number;
  /** The folders watched for it. */
  watched: Map<string, WatchedBy>;
  /** How long it rests after its last read. */
  rest: number;
  /** A change in a repository waits to be told. */
  isTelling: boolean;
}

interface Held {
  id: string;
  entries: Map<string, Entry>;
  inTurn: InTurn;
  repos: ReposOf;
  isGone: boolean;
}

const newEntry = (source: string, reader: SourceReader<unknown>): Entry => ({
  source,
  reader,
  answer: null,
  readAt: 0,
  holds: 0,
  last: null,
  heard: 0,
  seen: 0,
  folders: '',
  running: null,
  soonest: null,
  give: () => undefined,
  hasBegun: false,
  next: null,
  hasWarned: false,
  isForced: false,
  wasForced: false,
  askedAt: 0,
  watched: new Map(),
  rest: 0,
  isTelling: false,
});

function answerOf(entry: Entry, found: Answered<unknown>, readAt: number): Answer {
  if ('value' in found) {
    entry.last = { value: found.value, readAt };
    return { state: 'ready', ...entry.last };
  }
  if (!('isSignedOut' in found && found.isSignedOut)) entry.last = null;
  const act = found.act ? { act: found.act } : {};
  return 'off' in found ? { state: 'off', text: found.off, ...act } : { state: 'missing', text: found.missing, ...act };
}

const failureOf = ({ last }: Entry, error: unknown): Answer => ({ state: 'error', message: messageOf(error) || 'It could not be read.', ...(last ? { last } : {}) });

/** What failed, all of it or some parts, is tried again as soon as the first of them can be. */
const holdsFor = ({ maxAge = KEPT_MS }: SourceReader<unknown>, failures: readonly unknown[], now: number): number => Math.min(maxAge, ...failures.map((failure) => retryIn(failure, now)));

/** An event made it old; one that rests is old once it has rested, or when somebody wants it read again. */
const isOld = ({ heard, seen, reader }: Entry, age: number, force: boolean): boolean => heard !== seen && (force || age >= (reader.rest ?? 0));

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });

/** The sources by the event that makes them old. */
function sourcesByEvent(readers: ReadonlyMap<string, SourceReader<unknown>>): Map<string, string[]> {
  const byEvent = new Map<string, string[]>();
  for (const [source, { events }] of readers) for (const event of events) byEvent.set(event, [...(byEvent.get(event) ?? []), source]);
  return byEvent;
}

/** The project a source is read for; all of them, for a source that is told of all at once. */
function projectFor({ projectOf }: SourceHubDeps, projectId: string, { isOfAll }: SourceReader<unknown>): OverviewProject | null {
  if (projectId !== EVERYWHERE) return projectOf(projectId);
  return isOfAll ? { id: EVERYWHERE, name: '', root: '', folders: [] } : null;
}

class Hub implements SourceHub {
  readonly #deps: SourceHubDeps;
  readonly #readers: ReadonlyMap<string, SourceReader<unknown>>;
  readonly #byEvent: ReadonlyMap<string, string[]>;
  readonly #announcer: Announcer;
  readonly #held = new Map<string, Held>();
  readonly #askingGitHub = createTurns(ASKED_AT_ONCE);
  readonly #askingGitLab = createTurns(ASKED_AT_ONCE);

  constructor(deps: SourceHubDeps) {
    this.#deps = deps;
    this.#readers = new Map(Object.entries(deps.readers));
    this.#byEvent = sourcesByEvent(this.#readers);
    this.#announcer = createAnnouncer(deps.emit);
  }

  async read(projectId: string, source: string, { force = false }: { force?: boolean } = {}): Promise<Answer> {
    const reader = this.#readers.get(source);
    if (!reader) return NO_READER;
    try {
      const project = projectFor(this.#deps, projectId, reader);
      if (!project) {
        this.forget(projectId);
        return NO_PROJECT;
      }
      const held = this.#hold(projectId);
      const entry = held.entries.get(source) ?? newEntry(source, reader);
      held.entries.set(source, entry);
      const kept = this.#keptAnswer(entry, foldersOf(project), force);
      entry.askedAt = this.#deps.now();
      if (kept) {
        this.#watchOn(entry);
        return kept;
      }
      const answer = await this.#readOnce(held, entry, force);
      if (force && !held.isGone) this.#announcer.add(projectId, [source]);
      return answer;
    } catch (error) {
      return { state: 'error', message: messageOf(error) };
    }
  }

  hear(channel: string, args: readonly unknown[]): void {
    // 'sessions' is for the lists of sessions, many times a minute: the projects are as they were.
    if (channel === 'projects-changed' && args[0] !== 'sessions') this.#followProjects();
    if (channel === REPO_CHANGED) this.#hearRepository(args);
    if (channel === CHOSEN_REMOTE) this.#dropRows(args);
    const sources = this.#byEvent.get(channel);
    if (!sources) return;
    const holding = [...this.#held.values()].filter(({ entries }) => sources.some((source) => entries.has(source)));
    if (!holding.length) return;
    const ids = projectsTouched(args, { isProject: (id) => this.#held.has(id) || this.#deps.projectOf(id) !== null, ownerOf: this.#deps.sessions.ownerOf });
    const touched = holding.filter(({ id }) => ids === null || id === EVERYWHERE || ids.includes(id)).map((held) => ({ id: held.id, old: this.#touch(held, sources) }));
    if (ids === null)
      this.#announcer.add(
        null,
        touched.flatMap(({ old }) => old),
      );
    else for (const { id, old } of touched) this.#announcer.add(id, old);
  }

  forget(projectId: string): void {
    const held = this.#held.get(projectId);
    if (!held) return;
    held.isGone = true;
    this.#held.delete(projectId);
    this.#announcer.drop(projectId);
  }

  /** A repository changed: `detail` says when only its files did. */
  #hearRepository([folder, detail]: readonly unknown[]): void {
    if (typeof folder !== 'string') return;
    const isFilesOnly = fieldsOf(detail)['workingTree'] === true;
    for (const held of this.#held.values()) {
      for (const entry of held.entries.values()) {
        if (!entry.watched.has(folder) || (isFilesOnly && entry.reader.watches !== 'files')) continue;
        entry.heard += 1;
        void this.#tellRested(held, entry);
      }
    }
  }

  /** The user chose another remote for a repository. */
  #dropRows([projectId, service, path]: readonly unknown[]): void {
    for (const entry of this.#held.get(String(projectId))?.entries.values() ?? []) {
      const { last, reader } = entry;
      if (!last || !reader.events.includes(CHOSEN_REMOTE)) continue;
      const value = withoutRepo(last.value, service, path);
      entry.last = value === null ? null : { ...last, value };
    }
  }

  /** Says that a source is old once it has rested, if somebody still asks for it. */
  async #tellRested(held: Held, entry: Entry): Promise<void> {
    if (entry.isTelling) return;
    entry.isTelling = true;
    await entry.running;
    const left = entry.readAt + entry.rest - this.#deps.now();
    if (left > 0) await wait(Math.min(left, entry.rest));
    entry.isTelling = false;
    if (!held.isGone && (!entry.reader.watches || this.#isAskedFor(entry))) this.#announcer.add(held.id, [entry.source]);
  }

  #isAskedFor({ askedAt }: Entry): boolean {
    return Math.abs(this.#deps.now() - askedAt) <= ASKED_MS;
  }

  /** Somebody still looks at it: its repositories stay watched. */
  #watchOn({ watched }: Entry): void {
    for (const [folder, by] of watched) void this.#deps.watch(by, folder, ASKED_MS);
  }

  #reposOf(projectId: string): ReposOf {
    const { now, chosenRemotes } = this.#deps;
    return createRepos({ now, chosenRemotes: () => chosenRemotes(projectId) });
  }

  #hold(projectId: string): Held {
    const known = this.#held.get(projectId);
    if (known) return known;
    const held: Held = { id: projectId, entries: new Map(), inTurn: createTurns(HEAVY_AT_ONCE), repos: this.#reposOf(projectId), isGone: false };
    this.#held.set(projectId, held);
    return held;
  }

  /** Marks as old what is held of these sources, and says which are to be told now: one that rests is told later. */
  #touch(held: Held, sources: readonly string[]): string[] {
    return sources.filter((source) => {
      const entry = held.entries.get(source);
      if (!entry) return false;
      entry.heard += 1;
      if (entry.reader.rest) void this.#tellRested(held, entry);
      return !entry.reader.rest;
    });
  }

  /** A project was added, changed or deleted, or its folders were: what was read of the folders before is old. */
  #followProjects(): void {
    for (const held of [...this.#held.values()]) {
      if (held.id === EVERYWHERE) continue;
      const project = this.#deps.projectOf(held.id);
      if (!project) {
        this.forget(held.id);
        continue;
      }
      const folders = foldersOf(project);
      const moved = [...held.entries.values()].filter((entry) => entry.folders && entry.folders !== folders);
      const sources = moved.map(({ source }) => source);
      this.#announcer.add(held.id, this.#touch(held, sources));
    }
  }

  #keptAnswer(entry: Entry, foldersNow: string, force: boolean): Answer | null {
    const { reader, answer, readAt, holds, folders } = entry;
    const age = this.#deps.now() - readAt;
    if (reader.kind === 'now' || isOld(entry, age, force) || folders !== foldersNow) return null;
    // Nobody watched its repositories for a while: they may have changed without a word.
    if (reader.watches && !this.#isAskedFor(entry)) return null;
    const most = force ? Math.min(FORCE_MS, holds) : holds;
    // Before its own time: the computer's clock went back.
    return age >= 0 && age < most ? answer : null;
  }

  /**
   * Joins the read in progress; when an event came since it began, or the user asks to read again and it is not such a read,
   * the one that follows it, which is one for all too.
   */
  #readOnce(held: Held, entry: Entry, force: boolean): Promise<Answer> {
    entry.isForced ||= force;
    if (entry.next) return entry.next;
    if (!entry.running || !entry.soonest) return this.#start(held, entry);
    // It takes what was asked until it begins.
    if (!entry.hasBegun) return entry.soonest;
    const isOutdated = entry.heard !== entry.seen && !entry.reader.rest;
    if (!isOutdated && (entry.wasForced || !entry.isForced)) {
      entry.isForced = false;
      return entry.soonest;
    }
    const follow = (): Promise<Answer> => {
      entry.next = null;
      return this.#start(held, entry);
    };
    entry.next = entry.running.then(follow, follow);
    return entry.next;
  }

  #start(held: Held, entry: Entry): Promise<Answer> {
    entry.hasBegun = false;
    let isGiven = false;
    const soFar = new Promise<Answer>((resolve) => {
      entry.give = (answer) => {
        isGiven = true;
        resolve(answer);
      };
    });
    entry.running = this.#perform(held, entry).finally(() => {
      entry.running = null;
      entry.soonest = null;
      if (isGiven && !held.isGone) this.#announcer.add(held.id, [entry.source]);
    });
    entry.soonest = Promise.race([entry.running, soFar]);
    return entry.soonest;
  }

  async #perform(held: Held, entry: Entry): Promise<Answer> {
    const { now } = this.#deps;
    entry.rest = REST_MS;
    const { kind, isElsewhere = false } = entry.reader;
    const begin = (): Promise<Answered<unknown> | null> => this.#begin(held, entry);
    let answer: Answer;
    let failures: readonly unknown[];
    try {
      const found = await (kind === 'heavy' && !isElsewhere ? held.inTurn(begin) : begin());
      if (!found) return NO_PROJECT;
      answer = answerOf(entry, found, now());
      failures = 'value' in found ? (found.failures ?? []) : [];
    } catch (error) {
      answer = failureOf(entry, error);
      failures = [error];
    }
    entry.answer = answer;
    entry.readAt = now();
    entry.holds = holdsFor(entry.reader, failures, entry.readAt);
    if (failures.length) this.#warnOnce(held, entry, failures);
    else entry.hasWarned = false;
    return answer;
  }

  /** The reader starts, and its time with it; null when the project went while the read waited for its turn. */
  async #begin(held: Held, entry: Entry): Promise<Answered<unknown> | null> {
    const project = held.isGone ? null : projectFor(this.#deps, held.id, entry.reader);
    if (!project) return null;
    entry.hasBegun = true;
    entry.wasForced = entry.isForced;
    entry.isForced = false;
    entry.answer = null;
    entry.seen = entry.heard;
    entry.folders = foldersOf(project);
    entry.watched = new Map();
    const from = this.#deps.now();
    const ms = READ_LIMIT_MS[entry.reader.kind];
    const limit = startTimeLimit(ms, `It did not answer within ${ms / 1000} seconds.`);
    try {
      return await limit.within(() => entry.reader.read(project, this.#toolsFor(held, project, entry, limit)));
    } finally {
      limit.end();
      entry.rest = Math.max(entry.reader.rest ?? 0, Math.min(LONG_REST_MS, Math.max(REST_MS, 5 * (this.#deps.now() - from))));
    }
  }

  /** The log hears of a source that fails once, until it reads again. */
  #warnOnce({ id, isGone }: Held, entry: Entry, failures: readonly unknown[]): void {
    if (entry.hasWarned || isGone) return;
    entry.hasWarned = true;
    this.#deps.warn(`${entry.source} of project ${id}: ${[...new Set(failures.map(messageOf))].join('; ')}`);
  }

  /** What the readers ask the app with. `R` is what the handler of the channel answers, as its reader knows it. */
  #ask<R>(channel: string, ...args: unknown[]): Promise<R>;
  #ask(channel: string, ...args: unknown[]): Promise<unknown> {
    const { ask, limit } = this.#deps;
    return limit.guard(channel, args, async () => checked(await ask(channel, ...args)));
  }

  /** Asks in its turn, when it is a service that is asked. What waits for its turn asks nothing once the time is over. */
  #askWithin(kind: SourceReader<unknown>['kind'], limit: TimeLimit): ReadTools['ask'] {
    return (channel, ...args) =>
      limit.within(() => {
        if (kind !== 'network') return this.#ask(channel, ...args);
        const inTurn = channel.startsWith('get-gitlab-') ? this.#askingGitLab : this.#askingGitHub;
        return inTurn(() => limit.within(() => this.#ask(channel, ...args)));
      });
  }

  /** What a read asks with ends with its time: one that took too long asks nothing more. */
  #toolsFor(held: Held, project: OverviewProject, entry: Entry, limit: TimeLimit): ReadTools {
    const { reader, last, watched, wasForced } = entry;
    const { sessions, now, watch } = this.#deps;
    return {
      ask: this.#askWithin(reader.kind, limit),
      maxAge: wasForced ? FORCE_MS : (reader.maxAge ?? KEPT_MS),
      last,
      // Where there is an earlier value, that is in sight meanwhile.
      soFar: (value) => {
        if (!last) entry.give({ state: 'ready', value, readAt: now() });
      },
      repos: (service) => held.repos(project, service),
      watch: async (by, folder) => {
        if (!reader.watches) return;
        watched.set(folder, by);
        await limit.within(() => watch(by, folder, ASKED_MS));
      },
      sessionIds: () => sessions.idsOf(project.id),
      now,
    };
  }
}

export function createSourceHub(deps: SourceHubDeps): SourceHub {
  return new Hub(deps);
}

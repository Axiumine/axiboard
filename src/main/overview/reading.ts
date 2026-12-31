// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the hub (hub.ts) and the readers of the Overview's sources (readers/) have in common: what a reader is, what it
// is given to read with, and the error it throws. A reader asks the app what a window would ask it, and an answer that
// says it failed becomes an error here, so that none is taken for an empty list.
import type { SOURCE_KINDS, SourceData, SourceKind, SourceName } from '../../../shared/src/overview/sources';
import type { RowButton } from '../../../shared/src/overview/types';
import { isList, isRecord } from '../../common/unknown-values';

const RETRY_MS = 60_000;

/** The event after which what comes from a repository's remote is to be read again. */
export const CHOSEN_REMOTE = 'chosen-remote-changed';

export interface OverviewProject {
  id: string;
  name: string;
  root: string;
  /** The attached folders, in their order. */
  folders: readonly string[];
}

/**
 * What a reader found; what it could not read, it throws. `failures` are why some parts of the value could not be read
 * now: the value is given, but tried again as soon as the first of them can be. `isSignedOut`: what is missing is a login,
 * so nothing says that what was read before is no more.
 */
export type Answered<T> = { value: T; failures?: readonly unknown[] } | { off: string; act?: RowButton } | { missing: string; act?: RowButton; isSignedOut?: boolean };

/**
 * A repository of the project. `key` is the same for two worktrees of one repository, and for two folders inside it.
 * A folder that could not be read is one too, with `unread`: what is in it is not known, and must not look like nothing.
 */
export interface OverviewRepo {
  /** The folder of the project it was found from, as the app's handlers take it. */
  path: string;
  name: string;
  key: string;
  /** For one on a service: its server, and what its remote names there, such as `owner/name`; `remote` is that remote, when asking for it by name gives the same repository. */
  on?: { host: string; slug: string; remote?: string };
  /**
   * Why it could not be read, or could not be told to be on the service. `isKnown`: the name and the key are those of the
   * last time it was; else they are the folder's. `isGuess`: nothing says that there is a repository on the service at all.
   */
  unread?: { message: string; isKnown: boolean; isGuess?: true };
}

/** Where the repositories are looked for: on a service, or on this computer. A `checkout` is a folder under git: two worktrees of one repository are two. */
export type RepoService = 'github' | 'gitlab' | 'git' | 'checkout' | 'hg';

/** The programs whose repositories the app watches. */
export type WatchedBy = 'git' | 'hg';

export interface ReadTools<T = unknown> {
  /** Calls a handler as the window would; throws a SourceError when it answers that it failed. */
  ask: <R>(channel: string, ...args: unknown[]) => Promise<R>;
  /**
   * For what the tabs ask too (forge-answers.ts, open-pull-files.ts): how old an answer the app already has may be, in
   * milliseconds. As long as this source holds, or a few seconds when the user asked to read it again.
   */
  maxAge: number;
  /** The last value this source gave, with its time; null when there is none. */
  last: { value: T; readAt: number } | null;
  /** Gives what there is so far, when the rest takes long: it is in sight until the read is over, in a source that never gave anything. */
  soFar(value: T): void;
  /** The project's repositories, each once, and the folders that could not be read. */
  repos: (service: RepoService) => Promise<OverviewRepo[]>;
  /** Has a folder watched while somebody asks for this source: a change in it makes the answer old. To call before it is read. */
  watch: (by: WatchedBy, folder: string) => Promise<void>;
  /** Every session of the project, live or not. */
  sessionIds: () => Set<string>;
  now: () => number;
}

export interface SourceReader<T, K extends SourceKind = SourceKind> {
  /** `now` is quick and never kept; `heavy` takes the computer's time and `network` a server's. The apps read it in SOURCE_KINDS. */
  kind: K;
  /** How long an answer holds, for a kind that is kept; a minute when left out. */
  maxAge?: number;
  /** The events (broadcast.ts) after which it must be read again. */
  events: readonly string[];
  /** For a kind that is kept, how long it is left alone after a read, whatever its events say: they come too often for it. */
  rest?: number;
  /**
   * It only waits for a thread or a program that does one thing at a time by itself, and may be slow to begin: it takes no
   * turn from the heavy reads that work here.
   */
  isElsewhere?: true;
  /** It can be read for all the projects at once too, under the id of everywhere.ts. */
  isOfAll?: true;
  /** What makes it old in the folders it has watched: a commit, a branch, what is staged or, with `files`, any changed file too. */
  watches?: 'commits' | 'files';
  read(project: OverviewProject, tools: ReadTools<T>): Promise<Answered<T>>;
}

/** Every source has its reader. */
export type SourceReaders = { readonly [S in SourceName]: SourceReader<SourceData[S], (typeof SOURCE_KINDS)[S]> };

/** Why a source could not be read, with the code the handler gave when it gave one. */
export class SourceError extends Error {
  override readonly name = 'SourceError';
  readonly code: string | null;
  /** For a limit of requests: when it answers again. */
  readonly resetAt: number | null;

  constructor(message: string, { code, resetAt }: { code?: unknown; resetAt?: unknown } = {}) {
    super(message);
    this.code = typeof code === 'string' ? code : null;
    this.resetAt = typeof resetAt === 'number' && Number.isFinite(resetAt) ? resetAt : null;
  }
}

/** In how long something that failed is tried again: a minute, or when a limit of requests ends. */
export function retryIn(failure: unknown, now: number): number {
  const left = failure instanceof SourceError && failure.resetAt !== null ? failure.resetAt - now : 0;
  return left > 0 ? left : RETRY_MS;
}

/** The error an answer holds: `{ error }`, with or without `ok: false`. Null for an answer that is good. */
function failureIn(answer: unknown): SourceError | null {
  if (!isRecord(answer)) return null;
  const { error, ok, code, resetAt } = answer;
  if (!error && ok !== false) return null;
  return new SourceError(typeof error === 'string' && error ? error : 'The computer could not read it.', { code, resetAt });
}

/** The answer, unless it says it failed. */
export function checked<T>(answer: T): T {
  const failure = failureIn(answer);
  if (failure) throw failure;
  return answer;
}

/** What a handler declares that it answers, without its failures: `ask` throws those. */
export type Good<A> = Extract<A, { ok: true }>;

/** The fields of an answer. None is sure to be there, whatever its handler declares: it may be no object at all. */
export const partsOf = <T extends object>(answer: T | null): Partial<T> => ({ ...answer });

/** The answer as a list; anything else is an error, never an empty list. */
export function listIn<T>(answer: T[] | null | undefined, what: string): T[] {
  if (!isList(answer)) throw new SourceError(`The computer did not list ${what}.`);
  return answer;
}

/** The list a handler gives, as that handler declares it. */
export async function listFrom<T>(ask: ReadTools['ask'], [channel, ...args]: [channel: string, ...args: unknown[]], what: string): Promise<T[]> {
  return listIn(await ask<T[]>(channel, ...args), what);
}

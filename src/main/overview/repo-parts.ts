// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a source reads several repositories, for every source that does: each by itself, a few at a time. One that fails
// keeps what it gave before, with the time of that, and says why it failed; one that is no longer in the project is not
// kept. The source fails as a whole only when none could be read, and then the hub keeps its last value.
//
// One that is slow to answer does not hide the others: the first time, they are given without it.
//
// They are read from the one read longest ago: where there is no time for all of them, those left out come first the next time.
//
// Those on this computer (`git`, `hg`) are watched from before they are read (hub.ts), and each has a time of its own: a
// repository on a disk that does not answer takes nothing from the others.
import type { RepoPart } from '../../../shared/src/overview/sources';
import { codeOf, fieldsOf, isList, messageOf, present } from '../../common/unknown-values';
import { mapLimit } from '../disk-usage';
import { missingProgram, plainFailure } from './forge-failures';
import { retryIn, SourceError, type Answered, type OverviewRepo, type ReadTools } from './reading';
import { startTimeLimit, type TimeLimit } from './time-limit';

/** Repositories read at a time: each is a program and its network, or a program that reads the disk. */
const AT_ONCE = 4;
/** Less than a whole source has (hub.ts), so that a repository that never answers does not take the others with it. */
const REPOS_MS = 45_000;
/** How long the others wait for a slow one, the first time. */
const SOON_MS = 8000;
/** What one repository on this computer has of it. */
const LOCAL_MS = 20_000;
/** More rows than a card shows: the rest is in the total, and in the tab. */
const MOST_ITEMS = 60;

const SERVICES = ['github', 'gitlab', 'git', 'hg'] as const;
type Service = (typeof SERVICES)[number];
const SERVICE_NAMES: Record<Service, string> = { github: 'GitHub', gitlab: 'GitLab', git: 'Git', hg: 'Mercurial' };
/** There is nothing to ask with: the command of the service is missing, or signed out. */
const SIGNED_OUT = new Set(['gh-missing', 'gh-auth', 'glab-missing', 'glab-auth', 'hg-missing']);

/**
 * What one repository gives: `total` is how many there are, more than the items when they are too many to list; with `isCut`
 * nobody counted them, and there may be more.
 */
export interface PartRead<T> {
  items: T[];
  total: number;
  isCut?: boolean;
}

/**
 * How a source reads a repository of one service: with the `ask` it is given, which ends with its time, or with programs it
 * starts itself, each through `within`, so that none starts after that.
 */
export interface ServicePlan<T> {
  read: (repo: OverviewRepo, ask: ReadTools['ask'], within: TimeLimit['within']) => Promise<PartRead<T>>;
  /** What to say while nobody is signed in, or the program is missing: "Sign in to GitHub to see pull requests". */
  signIn: string;
  /** For git: each folder by itself, and not each repository once. */
  isByCheckout?: true;
}

export interface PartsPlan<T> {
  /** A service left out is not looked for. */
  services: { readonly [S in Service]?: ServicePlan<T> };
  /** What to say in a project that has no such repository. */
  none: string;
  /** The order of the widgets' rows, for a source that may have a great many items: only the first ones are given. */
  order?: (a: T, b: T) => number;
}

export interface PartsValue<T> {
  parts: RepoPart<T>[];
}

/** A repository to read; `service` is null for a folder nobody knows the service of. */
interface Place {
  repo: OverviewRepo;
  service: Service | null;
}
type Outcome<T> = Place & ({ part: RepoPart<T> } | { error: unknown });
type Failed = Place & { error: unknown };

/** The repositories on the services of the plan, each once: a folder that could never be read is in the list of each. */
async function placesOf<T>({ repos }: ReadTools<PartsValue<T>>, { services }: PartsPlan<T>): Promise<Place[]> {
  const wanted = SERVICES.filter((service) => services[service]);
  const lists = await Promise.all(wanted.map(async (service) => (await repos(services[service]?.isByCheckout ? 'checkout' : service)).map((repo): Place => ({ repo, service: repo.unread?.isKnown === false ? null : service }))));
  const places = [...new Map(lists.flat().map((place) => [place.repo.key, place])).values()];
  // Beside the repositories there are, a guess is not one that is missing.
  const sure = places.filter(({ repo }) => !repo.unread?.isGuess);
  return sure.length ? sure : places;
}

/** Reads each place, those read longest ago first, and gives what came of them in the order of the places. */
async function readInTurn<T>(places: readonly Place[], last: PartsValue<T> | undefined, read: (place: Place) => Promise<Outcome<T>>): Promise<Outcome<T>[]> {
  const readAt = new Map(last?.parts.map((part) => [part.key, part.readAt ?? 0]));
  const timeOf = ({ repo }: Place): number => readAt.get(repo.key) ?? 0;
  const turns = places.map((place, at) => ({ place, at })).sort((a, b) => timeOf(a.place) - timeOf(b.place));
  const outcomes = await mapLimit(turns, AT_ONCE, async ({ place, at }) => ({ at, outcome: await read(place) }));
  return outcomes.toSorted((a, b) => a.at - b.at).map(({ outcome }) => outcome);
}

/** The first items of all the parts together; each keeps the number of its own. */
function firstOf<T>(parts: RepoPart<T>[], order: PartsPlan<T>['order']): RepoPart<T>[] {
  const all = parts.flatMap(({ items }) => items);
  if (!order || all.length <= MOST_ITEMS) return parts;
  all.sort(order);
  const first = new Set(all.slice(0, MOST_ITEMS));
  return parts.map((part) => ({ ...part, items: part.items.filter((item) => first.has(item)) }));
}

const lateAfter = (ms: number): string => `It did not answer within ${ms / 1000} seconds.`;

const isLocal = (service: Service | null): service is 'git' | 'hg' => service === 'git' || service === 'hg';
const isForge = (service: Service | null): service is 'github' | 'gitlab' => service === 'github' || service === 'gitlab';

const partOf = <T>({ repo, service }: Place, { items, total, isCut }: PartRead<T>, readAt: number): RepoPart<T> => ({ key: repo.key, name: repo.name, service, repoPath: repo.path, ...(repo.on?.remote && { remote: repo.on.remote }), items, total, ...(isCut && { isCut }), readAt });

const inWords = (service: Service | null, error: unknown): unknown => (isForge(service) ? plainFailure(service, error) : error);

async function readPlace<T>(place: Place, { services }: PartsPlan<T>, tools: ReadTools<PartsValue<T>>, limit: TimeLimit): Promise<Outcome<T>> {
  const { repo, service } = place;
  const own = isLocal(service) ? startTimeLimit(LOCAL_MS, lateAfter(LOCAL_MS)) : null;
  const within: TimeLimit['within'] = (work) => limit.within(() => (own ? own.within(work) : work()));
  try {
    if (repo.unread) return { ...place, error: inWords(service, new SourceError(repo.unread.message)) };
    const how = present(service && services[service], 'way to read a repository');
    if (isLocal(service)) await within(() => tools.watch(service, repo.path));
    const read = await within(() => how.read(repo, (channel, ...args) => within(() => tools.ask(channel, ...args)), within));
    return { ...place, part: partOf(place, read, tools.now()) };
  } catch (error) {
    return { ...place, error: inWords(service, error) };
  } finally {
    own?.end();
  }
}

const isSignedOut = ({ error }: Failed): boolean => error instanceof SourceError && error.code !== null && SIGNED_OUT.has(error.code);

/** What a repository gave before; nothing, when it never did. */
function keptOf<T>(before: RepoPart<T> | undefined): Pick<RepoPart<T>, 'remote' | 'items' | 'total' | 'isCut' | 'readAt'> {
  if (!before) return { items: [], total: 0, readAt: null };
  const { remote, items, total, isCut, readAt } = before;
  return { ...(remote && { remote }), items, total, ...(isCut && { isCut }), readAt };
}

/** The part of a repository that failed: what it gave before, when it did, and why it gives nothing now. */
function failedPart<T>({ repo, service }: Place, before: RepoPart<T> | undefined, { message, until }: { message: string; until?: number | null }): RepoPart<T> {
  return { key: repo.key, name: repo.name, service, repoPath: repo.path, ...keptOf(before), failed: { message, ...(typeof until === 'number' ? { until } : {}) } };
}

/** What to say of a service there is nothing to ask with: its program is missing, or the login is. */
function awayText<T>(service: Service, failed: readonly Failed[], { services }: PartsPlan<T>): { text: string; canSignIn: boolean } {
  const missing = isForge(service)
    ? failed
        .filter((one) => one.service === service)
        .map(({ error }) => missingProgram(service, codeOf(error)))
        .find(Boolean)
    : null;
  // A program that is missing is not a thing to sign in to.
  return { text: missing ?? present(services[service], 'service of the plan').signIn, canSignIn: isForge(service) && !missing };
}

/** The services whose repositories were all asked for in vain, for want of a login or of a program. */
function signedOutOf<T>(outcomes: readonly Outcome<T>[]): Service[] {
  return SERVICES.filter((service) => {
    const asked = outcomes.filter((one) => one.service === service && !one.repo.unread);
    return asked.length > 0 && asked.every((one) => 'error' in one && isSignedOut(one));
  });
}

/** Puts together what was read now and, for what was not, what there was before. */
function partsOf<T>(outcomes: readonly Outcome<T>[], plan: PartsPlan<T>, last: PartsValue<T> | undefined): RepoPart<T>[] {
  const before = new Map(last?.parts.filter(({ readAt }) => readAt !== null).map((part) => [part.key, part]));
  const signedOut = signedOutOf(outcomes);
  const away = (service: Service): string =>
    awayText(
      service,
      outcomes.filter((one) => 'error' in one),
      plan,
    ).text;
  // A service nobody is signed in to, and that never gave anything, is one part: its repositories have all the same to say.
  const silent = signedOut.filter((service) => !outcomes.some((one) => one.service === service && !one.repo.unread && before.has(one.repo.key)));
  const parts = outcomes
    .filter(({ repo, service }) => repo.unread || !service || !silent.includes(service))
    .map((one) => {
      if ('part' in one) return one.part;
      const { repo, service, error } = one;
      const signIn = !repo.unread && service && signedOut.includes(service) ? away(service) : undefined;
      const until = error instanceof SourceError ? error.resetAt : null;
      return failedPart(one, before.get(repo.key), signIn === undefined ? { message: messageOf(error), until } : { message: signIn });
    });
  return [...parts, ...silent.map((service) => failedPart<T>({ repo: { key: service, name: SERVICE_NAMES[service], path: '' }, service }, undefined, { message: away(service) }))];
}

/** None could be read: a login or a program is missing, or the source fails with the error that can be tried again first. */
function noneOf<T>(failed: readonly Failed[], plan: PartsPlan<T>, now: number): Answered<PartsValue<T>> {
  // A folder that is gone may be none of these repositories: what keeps the known ones from being read comes before it.
  const known = failed.filter(({ service }) => service);
  const first = (known.length ? known : failed)
    .filter((one) => !isSignedOut(one))
    .sort((a, b) => retryIn(a.error, now) - retryIn(b.error, now))
    .at(0);
  if (first) throw first.error;
  const service = present(
    SERVICES.find((name) => failed.some((one) => one.service === name)),
    'service nobody is signed in to',
  );
  const { text: missing, canSignIn } = awayText(service, failed, plan);
  return { missing, ...(canSignIn && { act: { label: 'Sign in', action: { op: 'sign-in' as const, service } } }), isSignedOut: true };
}

/** What is left of a source's value without one of its repositories; null when that is nothing. */
export function withoutRepo(value: unknown, service: unknown, path: unknown): unknown {
  const { parts } = fieldsOf(value);
  const left = (isList(parts) ? parts : []).filter((part) => {
    const of = fieldsOf(part);
    return of['service'] !== service || of['repoPath'] !== path;
  });
  return left.length ? { parts: left } : null;
}

interface Early<T> {
  add: (outcome: Outcome<T>) => Outcome<T>;
  end: () => void;
}

/** Gives those that were read, once, when the others have had their time; the source is read to its end all the same. */
function startEarly<T>(places: readonly Place[], plan: PartsPlan<T>, tools: ReadTools<PartsValue<T>>): Early<T> {
  const done = new Map<string, Outcome<T>>();
  let isDue = false;
  const give = (): void => {
    if (!isDue || ![...done.values()].some((one) => 'part' in one)) return;
    isDue = false;
    const outcomes = places.map((place): Outcome<T> => done.get(place.repo.key) ?? { ...place, error: new SourceError('It has not answered yet.') });
    tools.soFar({ parts: firstOf(partsOf(outcomes, plan, undefined), plan.order) });
  };
  const timer = setTimeout(() => {
    isDue = true;
    give();
  }, SOON_MS);
  timer.unref();
  return {
    add(outcome) {
      done.set(outcome.repo.key, outcome);
      give();
      return outcome;
    },
    end: () => {
      clearTimeout(timer);
    },
  };
}

/** Reads every repository of the plan's services, and puts together what they give. */
export async function readParts<T>(tools: ReadTools<PartsValue<T>>, plan: PartsPlan<T>): Promise<Answered<PartsValue<T>>> {
  const limit = startTimeLimit(REPOS_MS, lateAfter(REPOS_MS));
  let early: Early<T> | null = null;
  try {
    const places = await placesOf(tools, plan);
    if (!places.length) return { missing: plan.none };
    // Only guesses: that nobody can say is not a failure, and not that there is none.
    const guess = places.every(({ repo }) => repo.unread?.isGuess) ? places[0]?.repo.unread : undefined;
    if (guess) return { missing: guess.message, isSignedOut: true };
    const { add } = (early = startEarly(places, plan, tools));
    const outcomes = await readInTurn(places, tools.last?.value, async (place) => add(await readPlace(place, plan, tools, limit)));
    const failed = outcomes.filter((one) => 'error' in one);
    if (failed.length === outcomes.length) return noneOf(failed, plan, tools.now());
    const failures = failed.filter((one) => !isSignedOut(one)).map(({ error }) => error);
    return { value: { parts: firstOf(partsOf(outcomes, plan, tools.last?.value), plan.order) }, failures };
  } finally {
    early?.end();
    limit.end();
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a source reads several repositories, for every source that does: each by itself, a few at a time. One that fails
// keeps what it gave before, with the time of that, and says why it failed; one that is no longer in the project is not
// kept. The source fails as a whole only when none could be read, and then the hub keeps its last value.
import type { RepoPart } from '../../../shared/src/overview/sources';
import { messageOf } from '../../common/unknown-values';
import { mapLimit } from '../disk-usage';
import { SourceError, type Answered, type OverviewRepo, type ReadTools } from './reading';
import { startTimeLimit, type TimeLimit } from './time-limit';

/** Repositories read at a time: each is a program and its network. */
const AT_ONCE = 4;
/** Less than a whole source has (hub.ts), so that a repository that never answers does not take the others with it. */
const REPOS_MS = 45_000;

type Service = 'github' | 'gitlab';
const SERVICES = ['github', 'gitlab'] as const;
const SERVICE_NAMES: Record<Service, string> = { github: 'GitHub', gitlab: 'GitLab' };
/** There is no login to ask with: the command of the service is missing, or signed out. */
const SIGNED_OUT = new Set(['gh-missing', 'gh-auth', 'glab-missing', 'glab-auth']);

/** What one repository gives: `total` is how many there are, more than the items when they are too many to list. */
export interface PartRead<T> { items: T[]; total: number }

/** How a source reads a repository of one service. */
export interface ServicePlan<T> {
  read: (repo: OverviewRepo) => Promise<PartRead<T>>;
  /** What to say while nobody is signed in: "Sign in to GitHub to see pull requests". */
  signIn: string;
}

export interface PartsPlan<T> {
  /** A service left out is not looked for. */
  services: { readonly [S in Service]?: ServicePlan<T> };
  /** What to say in a project that has no such repository. */
  none: string;
}

export interface PartsValue<T> { parts: RepoPart<T>[] }

/** A repository to read; `service` is null for a folder nobody knows the service of. */
interface Place { repo: OverviewRepo; service: Service | null }
type Outcome<T> = Place & ({ part: RepoPart<T> } | { error: unknown });
type Failed = Place & { error: unknown };

/** The repositories on the services of the plan, each once: a folder that could never be read is in the list of each. */
async function placesOf<T>({ repos }: ReadTools<PartsValue<T>>, { services }: PartsPlan<T>): Promise<Place[]> {
  const wanted = SERVICES.filter(service => services[service]);
  const lists = await Promise.all(wanted.map(async service =>
    (await repos(service)).map((repo): Place => ({ repo, service: repo.unread?.isKnown === false ? null : service }))));
  return [...new Map(lists.flat().map(place => [place.repo.key, place])).values()];
}

async function readPlace<T>(place: Place, plan: PartsPlan<T>, limit: TimeLimit, now: () => number): Promise<Outcome<T>> {
  const { repo, service } = place;
  try {
    const how = service && plan.services[service];
    if (repo.unread || !how) throw new SourceError(repo.unread?.message ?? 'It could not be read.');
    const { items, total } = await limit.within(() => how.read(repo));
    return { ...place, part: { key: repo.key, name: repo.name, service, repoPath: repo.path, items, total, readAt: now() } };
  } catch (error) {
    return { ...place, error };
  }
}

const isSignedOut = ({ error }: Failed): boolean => error instanceof SourceError && error.code !== null && SIGNED_OUT.has(error.code);

/** The part of a repository that failed: what it gave before, if it did, and why it gives nothing now. */
function failedPart<T>({ repo, service, error }: Failed, last: PartsValue<T> | undefined): RepoPart<T> {
  const before = last?.parts.find(({ key }) => key === repo.key);
  const until = error instanceof SourceError ? error.resetAt : null;
  return {
    key: repo.key, name: repo.name, service, repoPath: repo.path, items: before?.items ?? [], total: before?.total ?? 0, readAt: before?.readAt ?? null,
    failed: { message: messageOf(error), ...(until === null ? {} : { until }) },
  };
}

/** A service nobody is signed in to is one part, with its name: its repositories have all the same to say. */
const signedOutPart = <T>(service: Service, message: string): RepoPart<T> =>
  ({ key: service, name: SERVICE_NAMES[service], service, repoPath: '', items: [], total: 0, readAt: null, failed: { message } });

/** The services whose repositories were all asked for in vain, for want of a login. */
function signedOutOf<T>(outcomes: readonly Outcome<T>[]): Service[] {
  return SERVICES.filter((service) => {
    const asked = outcomes.filter(one => one.service === service && !one.repo.unread);
    return asked.length > 0 && asked.every(one => 'error' in one && isSignedOut(one));
  });
}

/** None could be read: a login is missing, or the first real error is the source's. */
function noneOf<T>(failed: readonly Failed[], { services }: PartsPlan<T>): Answered<PartsValue<T>> {
  const broken = failed.find(one => !isSignedOut(one));
  if (broken) throw broken.error;
  const service = failed.some(one => one.service === 'github') ? 'github' : 'gitlab';
  return { missing: services[service]?.signIn ?? '', act: { label: 'Sign in', action: { op: 'sign-in', service } } };
}

/** Reads every repository of the plan's services, and puts together what they give. */
export async function readParts<T>(tools: ReadTools<PartsValue<T>>, plan: PartsPlan<T>): Promise<Answered<PartsValue<T>>> {
  const limit = startTimeLimit(REPOS_MS, `It did not answer within ${REPOS_MS / 1000} seconds.`);
  try {
    const places = await placesOf(tools, plan);
    if (!places.length) return { missing: plan.none };
    const outcomes = await mapLimit(places, AT_ONCE, place => readPlace(place, plan, limit, tools.now));
    const failed = outcomes.filter(one => 'error' in one);
    if (failed.length === outcomes.length) return noneOf(failed, plan);
    const signedOut = signedOutOf(outcomes);
    const told = outcomes.filter(({ repo, service }) => repo.unread || !service || !signedOut.includes(service));
    const parts = [
      ...told.map(one => ('part' in one ? one.part : failedPart(one, tools.last?.value))),
      ...signedOut.map(service => signedOutPart<T>(service, plan.services[service]?.signIn ?? '')),
    ];
    const broken = failed.find(one => !isSignedOut(one));
    return { value: { parts }, ...(broken ? { failure: broken.error } : {}) };
  } finally {
    limit.end();
  }
}
